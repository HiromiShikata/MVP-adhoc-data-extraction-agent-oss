import { createReadStream, existsSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";

const listen = (server, port) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });

const readBody = (request) =>
  new Promise((resolve, reject) => {
    let data = "";
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      data += chunk;
    });
    request.on("end", () => resolve(data));
    request.on("error", reject);
  });

const sendJson = (response, status, body) => {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

// Fake OpenID discovery for an issuer of the form `/idp/{name}` on this server.
// The issuer in the document equals the issuer the caller asked for.
const openIdIssuerPathPattern =
  /^(\/idp\/[a-z0-9-]+)\/\.well-known\/openid-configuration$/;

export const startFixtureServer = ({ port, keyFile, certFile, fixturesDir }) =>
  listen(
    https.createServer(
      { key: readFileSync(keyFile), cert: readFileSync(certFile) },
      (request, response) => {
        const requestPath = new URL(request.url ?? "/", "https://localhost")
          .pathname;
        const discovery = requestPath.match(openIdIssuerPathPattern);
        if (request.method === "GET" && discovery) {
          const issuer = `https://localhost:${port}${discovery[1]}`;
          sendJson(response, 200, {
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            jwks_uri: `${issuer}/jwks`,
          });
          return;
        }
        const name = path.basename(requestPath);
        const file = path.join(fixturesDir, name);
        if (
          request.method !== "GET" ||
          !name.endsWith(".html") ||
          !existsSync(file)
        ) {
          sendJson(response, 404, { error: "not found" });
          return;
        }
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        createReadStream(file).pipe(response);
      },
    ),
    port,
  );

export const startMailServer = ({ port }) => {
  const messages = [];
  return listen(
    http.createServer(async (request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (
        request.method === "POST" &&
        url.pathname === "/v2/email/outbound-emails"
      ) {
        let body;
        try {
          body = JSON.parse(await readBody(request));
        } catch {
          sendJson(response, 400, { error: "invalid JSON" });
          return;
        }
        const id = `e2e-${messages.length + 1}`;
        messages.push({
          id,
          from: body.FromEmailAddress ?? "",
          to: body.Destination?.ToAddresses ?? [],
          subject: body.Content?.Simple?.Subject?.Data ?? "",
          textBody: body.Content?.Simple?.Body?.Text?.Data ?? "",
          receivedAt: new Date().toISOString(),
        });
        sendJson(response, 200, { MessageId: id });
        return;
      }
      if (request.method === "GET" && url.pathname === "/inbox") {
        sendJson(response, 200, messages);
        return;
      }
      sendJson(response, 404, { error: "not found" });
    }),
    port,
  );
};
