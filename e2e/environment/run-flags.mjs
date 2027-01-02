import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { startFixtureServer, startMailServer } from "./fake-services.mjs";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const workDir = path.join(root, ".e2e");
const logDir = path.join(workDir, "logs");
const localBin = (name) => path.join(root, "node_modules", ".bin", name);
const serveOnly = process.argv.includes("--serve");
const fixturePort = 9443;
const superAdminEmail = "e2e-superadmin@example.invalid";
const legalEffectiveDateForFlagsOn = "2026-12-01";

const specSwitches = {
  on: { E2E_TWO_FACTOR: "on", E2E_TENANT_EXPORT_ENABLED: "true" },
  off: { E2E_TWO_FACTOR: "off", E2E_TENANT_EXPORT_ENABLED: "false" },
};

const readFlagNames = () => {
  const names = readFileSync(path.join(root, "e2e", "flags-on.txt"), "utf8")
    .split("\n")
    .map((line) => line.replace(/#.*$/, "").trim())
    .filter((line) => line !== "");
  for (const name of names) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) {
      throw new Error(`Invalid setting name in e2e/flags-on.txt: ${name}`);
    }
  }
  return names;
};

const writeE2eWranglerConfig = () => {
  const source = readFileSync(path.join(root, "wrangler.toml"), "utf8");
  const withoutAi = source.replace(/^\[ai\][\s\S]*?(?=^\[)/m, "");
  if (withoutAi === source) {
    throw new Error("wrangler.toml has no top-level [ai] table to remove");
  }
  const config = withoutAi.replace(
    'main = "src/worker/index.ts"',
    'main = "e2e/environment/worker-entry.ts"',
  );
  if (config === withoutAi) {
    throw new Error("wrangler.toml has no top-level main entry to replace");
  }
  writeFileSync(path.join(root, "wrangler.e2e.toml"), config);
};

const makeTls = (dir) => {
  mkdirSync(dir, { recursive: true });
  const openssl = (args) => {
    const result = spawnSync("openssl", args, { cwd: dir, encoding: "utf8" });
    if (result.status !== 0) {
      throw new Error(`openssl ${args[0]} failed: ${result.stderr}`);
    }
  };
  openssl([
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "ca.key",
    "-out",
    "ca.pem",
    "-days",
    "2",
    "-subj",
    "/CN=e2e-local-ca",
    "-addext",
    "basicConstraints=critical,CA:TRUE",
  ]);
  openssl([
    "req",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "server.key",
    "-out",
    "server.csr",
    "-subj",
    "/CN=localhost",
  ]);
  writeFileSync(
    path.join(dir, "server.ext"),
    "subjectAltName=DNS:localhost,IP:127.0.0.1\nbasicConstraints=critical,CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n",
  );
  openssl([
    "x509",
    "-req",
    "-in",
    "server.csr",
    "-CA",
    "ca.pem",
    "-CAkey",
    "ca.key",
    "-CAcreateserial",
    "-out",
    "server.pem",
    "-days",
    "2",
    "-extfile",
    "server.ext",
  ]);
  const systemRoots = "/etc/ssl/certs/ca-certificates.crt";
  const bundle = path.join(dir, "bundle.pem");
  writeFileSync(
    bundle,
    `${existsSync(systemRoots) ? readFileSync(systemRoots, "utf8") : ""}${readFileSync(path.join(dir, "ca.pem"), "utf8")}`,
  );
  return {
    keyFile: path.join(dir, "server.key"),
    certFile: path.join(dir, "server.pem"),
    bundleFile: bundle,
  };
};

const runLogged = (command, args, { env, logFile }) =>
  new Promise((resolve, reject) => {
    const out = openSync(logFile, "w");
    const child = spawn(command, args, {
      cwd: root,
      env,
      stdio: ["ignore", out, out],
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else
        reject(
          new Error(
            `${path.basename(command)} ${args[0]} exited with ${code}; see ${logFile}`,
          ),
        );
    });
  });

const waitForHttp = async (url, logFile) => {
  const deadline = Date.now() + 600_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) return;
    } catch {}
    await sleep(1_000);
  }
  throw new Error(`${url} did not become ready; see ${logFile}`);
};

const main = async () => {
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(logDir, { recursive: true });
  const flags = readFlagNames();
  writeE2eWranglerConfig();
  const tls = makeTls(path.join(workDir, "tls"));
  const stacks = ["on", "off"].map((name) => {
    const dir = path.join(workDir, name);
    return {
      name,
      workerPort: name === "on" ? 9787 : 9788,
      mailPort: name === "on" ? 9025 : 9026,
      inspectorPort: name === "on" ? 9231 : 9232,
      distDir: path.join(dir, "dist"),
      stateDir: path.join(dir, "state"),
      flagNames: name === "on" ? flags : [],
      logFile: path.join(logDir, `worker-${name}.log`),
    };
  });
  const fixtureOrigin = `https://localhost:${fixturePort}`;
  const superAdminPassword = randomUUID();
  const children = [];
  const servers = [];
  const cleanup = () => {
    for (const child of children) child.kill("SIGTERM");
    for (const server of servers) server.close();
  };
  process.on("SIGINT", () => {
    cleanup();
    process.exit(130);
  });
  try {
    for (const stack of stacks) {
      const env = { ...process.env };
      for (const key of Object.keys(env))
        if (key.startsWith("VITE_")) delete env[key];
      if (stack.name === "on")
        for (const name of flags) env[`VITE_${name}`] = "true";
      await runLogged(
        localBin("vite"),
        ["build", "--outDir", stack.distDir, "--emptyOutDir"],
        {
          env,
          logFile: path.join(logDir, `build-${stack.name}.log`),
        },
      );
    }
    for (const stack of stacks) {
      await runLogged(
        localBin("wrangler"),
        [
          "--config",
          "wrangler.e2e.toml",
          "d1",
          "migrations",
          "apply",
          "DB",
          "--local",
          "--persist-to",
          stack.stateDir,
        ],
        {
          env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
          logFile: path.join(logDir, `migrate-${stack.name}.log`),
        },
      );
      await runLogged(
        process.execPath,
        [
          "--experimental-strip-types",
          "scripts/create-super-admin.ts",
          "--local",
          "--persist-to",
          stack.stateDir,
          "--config",
          "wrangler.e2e.toml",
        ],
        {
          env: {
            ...process.env,
            WRANGLER_SEND_METRICS: "false",
            SUPERADMIN_EMAIL: superAdminEmail,
            SUPERADMIN_NAME: "E2E SuperAdmin",
            SUPERADMIN_PASSWORD: superAdminPassword,
          },
          logFile: path.join(logDir, `seed-${stack.name}.log`),
        },
      );
    }
    servers.push(
      await startFixtureServer({
        port: fixturePort,
        keyFile: tls.keyFile,
        certFile: tls.certFile,
        fixturesDir: path.join(root, "e2e", "fixtures"),
      }),
    );
    for (const stack of stacks) {
      servers.push(await startMailServer({ port: stack.mailPort }));
      const args = [
        "--config",
        "wrangler.e2e.toml",
        "dev",
        "--ip",
        "127.0.0.1",
        "--port",
        String(stack.workerPort),
        "--inspector-port",
        String(stack.inspectorPort),
        "--persist-to",
        stack.stateDir,
        "--assets",
        stack.distDir,
        "--show-interactive-dev-session=false",
        "--var",
        "ALLOWED_IMPORT_HOSTS:localhost",
        "--var",
        `SES_ENDPOINT:http://127.0.0.1:${stack.mailPort}`,
        "--var",
        "AWS_ACCESS_KEY_ID:e2e-local-only",
        "--var",
        "AWS_SECRET_ACCESS_KEY:e2e-local-only",
      ];
      for (const name of stack.flagNames) args.push("--var", `${name}:true`);
      if (stack.name === "on")
        args.push(
          "--var",
          `LEGAL_EFFECTIVE_DATE:${legalEffectiveDateForFlagsOn}`,
        );
      const out = openSync(stack.logFile, "w");
      children.push(
        spawn(localBin("wrangler"), args, {
          cwd: root,
          env: {
            ...process.env,
            WRANGLER_SEND_METRICS: "false",
            SSL_CERT_FILE: tls.bundleFile,
          },
          stdio: ["ignore", out, out],
        }),
      );
    }
    for (const stack of stacks) {
      await waitForHttp(
        `http://127.0.0.1:${stack.workerPort}/login`,
        stack.logFile,
      );
    }
    const urls = stacks.map(
      (stack) =>
        `${stack.name}: http://127.0.0.1:${stack.workerPort} (mail ${stack.mailPort})`,
    );
    console.log(
      `e2e stacks ready. ${urls.join("; ")}; fixtures ${fixtureOrigin}`,
    );
    if (serveOnly) {
      await new Promise(() => {});
    }
    let failed = false;
    for (const stack of stacks) {
      const code = await new Promise((resolve, reject) => {
        const child = spawn(
          localBin("playwright"),
          ["test", `--project=flags-${stack.name}`],
          {
            cwd: root,
            stdio: "inherit",
            env: {
              ...process.env,
              ...specSwitches[stack.name],
              E2E_BASE_URL: `http://127.0.0.1:${stack.workerPort}`,
              E2E_SUPERADMIN_EMAIL: superAdminEmail,
              E2E_SUPERADMIN_PASSWORD: superAdminPassword,
              E2E_STORE_FIXTURE_ORIGIN: fixtureOrigin,
              PASSWORD_RESET_MAIL_INBOX_URL: `http://127.0.0.1:${stack.mailPort}/inbox`,
            },
          },
        );
        child.on("error", reject);
        child.on("close", (exitCode) => resolve(exitCode ?? 1));
      });
      if (code !== 0) failed = true;
    }
    process.exitCode = failed ? 1 : 0;
  } finally {
    cleanup();
  }
};

await main();
