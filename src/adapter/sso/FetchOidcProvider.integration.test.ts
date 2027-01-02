import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Unstable_DevWorker } from "wrangler";

describe("FetchOidcProvider on workerd", { timeout: 30_000 }, () => {
  let discoveryServer: Server;
  let worker: Unstable_DevWorker;
  let workerDirectory: string;
  let issuer: string;

  beforeAll(async () => {
    discoveryServer = createServer((request, response) => {
      if (request.url !== "/.well-known/openid-configuration") {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/authorize`,
          token_endpoint: `${issuer}/token`,
          jwks_uri: `${issuer}/jwks`,
        }),
      );
    });
    await new Promise<void>((resolve) =>
      discoveryServer.listen(0, "127.0.0.1", resolve),
    );
    const address = discoveryServer.address();
    if (address === null || typeof address === "string")
      throw new Error("discovery server did not expose a TCP address");
    issuer = `http://127.0.0.1:${address.port}`;

    workerDirectory = await mkdtemp(join(tmpdir(), "oidc-provider-"));
    const configPath = join(workerDirectory, "wrangler.toml");
    const scriptPath = join(workerDirectory, "worker.ts");
    const providerPath = join(
      process.cwd(),
      "src/adapter/sso/FetchOidcProvider.ts",
    );
    await writeFile(
      configPath,
      [
        'name = "oidc-provider"',
        'compatibility_date = "2026-12-01"',
      ].join("\n"),
    );
    await writeFile(
      scriptPath,
      [
        `import { FetchOidcProvider } from ${JSON.stringify(providerPath)};`,
        "export default {",
        "  async fetch(request) {",
        '    const issuer = new URL(request.url).searchParams.get("issuer");',
        "    return Response.json(await new FetchOidcProvider().discover(issuer));",
        "  },",
        "};",
      ].join("\n"),
    );
    const { unstable_dev } = await import("wrangler");
    worker = await unstable_dev(scriptPath, {
      config: configPath,
      ip: "127.0.0.1",
      persist: false,
      logLevel: "error",
      experimental: {
        disableExperimentalWarning: true,
        disableDevRegistry: true,
        watch: false,
      },
    });
  }, 30_000);

  afterAll(async () => {
    await worker?.stop();
    await new Promise<void>((resolve) =>
      discoveryServer.close(() => resolve()),
    );
    await rm(workerDirectory, { recursive: true, force: true });
  });

  it("discovers the provider document through the global fetch", async () => {
    const response = await worker.fetch(
      `/?issuer=${encodeURIComponent(issuer)}`,
    );
    await expect(response.json()).resolves.toEqual({
      issuer,
      authorizationEndpoint: `${issuer}/authorize`,
      tokenEndpoint: `${issuer}/token`,
      jwksUri: `${issuer}/jwks`,
    });
  });
});
