import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import {
  fetchWithoutFollowingRedirects,
  HttpImportPage,
} from "./HttpImportPage";

const listeningServer = async () => {
  const paths: string[] = [];
  const server = createServer((request, response) => {
    paths.push(request.url ?? "");
    if (request.url === "/start") {
      response.writeHead(302, { location: "/target" });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html" });
    response.end("target");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("server did not bind");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    paths,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
};

describe("HttpImportPage transport", () => {
  it("returns a redirect response without requesting its Location target", async () => {
    const server = await listeningServer();
    try {
      const response = await fetchWithoutFollowingRedirects(
        `${server.origin}/start`,
      );

      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe("/target");
      expect(server.paths).toEqual(["/start"]);
    } finally {
      await server.close();
    }
  });

  it("refuses a loopback source before making a request", async () => {
    const server = await listeningServer();
    try {
      const adapter = new HttpImportPage(undefined, undefined, undefined, true);

      await expect(
        adapter.fetchPage(`${server.origin}/start`, "tenant-1"),
      ).rejects.toThrow();
      expect(server.paths).toEqual([]);
    } finally {
      await server.close();
    }
  });
});
