import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer as createHttpServer, type Server } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Runs the outbound fetch of a Worker in a local workerd (the open-source
// runtime behind Workers) and checks that its connect-time network filter
// refuses internal destinations. The source check in HttpImportPage resolves a
// host once; the connection is made later and resolves again, so a host that
// changes its answer in between is refused here.

const workerSource = `export default {
  async fetch(request) {
    const target = new URL(request.url).searchParams.get("url") ?? "";
    try {
      const response = await fetch(target, { redirect: "manual" });
      return Response.json({ ok: true, status: response.status });
    } catch (error) {
      return Response.json({ ok: false, error: String(error) });
    }
  },
};
`;

const workerdBinary = (): string => {
  const arch = process.arch === "arm64" ? "arm64" : "64";
  return join(
    process.cwd(),
    "node_modules",
    "@cloudflare",
    `workerd-${process.platform}-${arch}`,
    "bin",
    "workerd",
  );
};

const configText = (
  probePort: number,
  loopPort: number,
): string => `using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (name = "probe", worker = .probeWorker),
    (name = "probeLoop", worker = .probeLoopWorker),
    (name = "loopback", network = (allow = ["127.0.0.1/32"])),
  ],
  sockets = [
    (name = "probeSocket", address = "127.0.0.1:${probePort}", http = (), service = "probe"),
    (name = "probeLoopSocket", address = "127.0.0.1:${loopPort}", http = (), service = "probeLoop"),
  ],
);

const probeWorker :Workerd.Worker = (
  modules = [(name = "worker.js", esModule = embed "worker.js")],
  compatibilityDate = "2026-01-01",
);

const probeLoopWorker :Workerd.Worker = (
  modules = [(name = "worker.js", esModule = embed "worker.js")],
  compatibilityDate = "2026-01-01",
  globalOutbound = "loopback",
);
`;

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() =>
        address && typeof address !== "string"
          ? resolve(address.port)
          : reject(new Error("no port")),
      );
    });
  });

const listenLocal = (): Promise<{ server: Server; port: number }> =>
  new Promise((resolve, reject) => {
    const server = createHttpServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("reached");
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address && typeof address !== "string")
        resolve({ server, port: address.port });
      else reject(new Error("no port"));
    });
  });

type ProbeAnswer = { ok: boolean; status?: number; error?: string };

describe("HttpImportPage outbound connection in local workerd", () => {
  let runtime: ChildProcess | undefined;
  let directory = "";
  let probeBase = "";
  let probeLoopBase = "";
  let localServer: Server;
  let localPort = 0;
  let stderr = "";

  const probe = async (base: string, target: string): Promise<ProbeAnswer> => {
    const response = await fetch(`${base}/?url=${encodeURIComponent(target)}`);
    return (await response.json()) as ProbeAnswer;
  };

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "workerd-connect-filter-"));
    const probePort = await freePort();
    const loopPort = await freePort();
    await writeFile(join(directory, "worker.js"), workerSource);
    await writeFile(
      join(directory, "config.capnp"),
      configText(probePort, loopPort),
    );
    const local = await listenLocal();
    localServer = local.server;
    localPort = local.port;
    runtime = spawn(
      workerdBinary(),
      ["serve", join(directory, "config.capnp"), "--experimental"],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    runtime.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    probeBase = `http://127.0.0.1:${probePort}`;
    probeLoopBase = `http://127.0.0.1:${loopPort}`;
    const deadline = Date.now() + 20000;
    for (;;) {
      try {
        await probe(probeBase, "https://100.64.0.1/");
        break;
      } catch (error) {
        if (Date.now() > deadline)
          throw new Error(`workerd did not start: ${stderr} ${error}`);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
  }, 30000);

  afterAll(async () => {
    runtime?.kill("SIGTERM");
    await new Promise<void>((resolve) => localServer.close(() => resolve()));
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  // The probe worker has no network override, so its outbound fetch uses the
  // default filter. Only the "loopback" service has an allow list, and only the
  // control test below uses it.
  it.each([
    ["https://100.64.0.1/", "a 100.64.0.0/10 address"],
    ["https://10.0.0.1/", "a private 10.0.0.0/8 address"],
    ["http://169.254.169.254/", "a link-local metadata address"],
    ["http://127.0.0.1:LOCAL/", "a loopback address with a listening server"],
    [
      "http://localhost:LOCAL/",
      "a host name that resolves to loopback at connect time",
    ],
  ])("refuses %s (%s)", async (target, _description) => {
    const url = target.replace("LOCAL", String(localPort));
    const answer = await probe(probeBase, url);
    expect(answer.ok).toBe(false);
    expect(answer.error).toContain("is not allowed");
  });

  it("reaches the same loopback server through an outbound that allows loopback, so the refusals come from the filter", async () => {
    const answer = await probe(probeLoopBase, `http://127.0.0.1:${localPort}/`);
    expect(answer).toEqual({ ok: true, status: 200 });
    const refused = await probe(probeBase, `http://127.0.0.1:${localPort}/`);
    expect(refused.ok).toBe(false);
  });
});
