import worker from "../../src/worker/index";
import { fakeWorkersAi } from "./fake-workers-ai";

type Environment = Parameters<typeof worker.fetch>[1];

// The SSO OIDC adapter calls the global fetch unbound, which workerd rejects
// with a TypeError. Answer the fake discovery of the e2e fixture server here,
// with the same document shape fake-services.mjs serves, and delegate the rest.
const openIdDiscoveryPattern =
  /^(https:\/\/[^/]+\/idp\/[a-z0-9-]+)\/\.well-known\/openid-configuration$/;
const nativeFetch = fetch.bind(globalThis);
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  const match = url.match(openIdDiscoveryPattern);
  if (match && (init?.method ?? "GET") === "GET") {
    const issuer = match[1];
    return Promise.resolve(
      Response.json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
      }),
    );
  }
  return nativeFetch(input, init);
}) as typeof fetch;

export default {
  scheduled: worker.scheduled,
  fetch(request: Request, environment: Environment) {
    return worker.fetch(request, {
      ...environment,
      AI: fakeWorkersAi as unknown as Environment["AI"],
    });
  },
};
