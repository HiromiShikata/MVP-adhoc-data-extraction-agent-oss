import { describe, expect, it, vi } from "vitest";
import { FetchOidcProvider } from "./FetchOidcProvider";

const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
describe("FetchOidcProvider", () => {
  it("maps discovery and JWKS responses and rejects non-2xx or malformed responses", async () => {
    const cases = [
      {
        body: {
          issuer: "https://issuer.example",
          authorization_endpoint: "https://issuer.example/auth",
          token_endpoint: "https://issuer.example/token",
          jwks_uri: "https://issuer.example/jwks",
        },
        expected: {
          issuer: "https://issuer.example",
          authorizationEndpoint: "https://issuer.example/auth",
          tokenEndpoint: "https://issuer.example/token",
          jwksUri: "https://issuer.example/jwks",
        },
      },
      { body: { issuer: "https://issuer.example" }, expected: null },
      { body: {}, status: 500, expected: null },
    ] as const;
    for (const testCase of cases) {
      const provider = new FetchOidcProvider(async () =>
        response(testCase.body, testCase.status),
      );
      await expect(
        provider.discover("https://issuer.example"),
      ).resolves.toEqual(testCase.expected);
    }
    const provider = new FetchOidcProvider(async () =>
      response({ keys: [{ kty: "RSA", kid: "key-1" }] }),
    );
    await expect(
      provider.fetchJwks("https://issuer.example/jwks"),
    ).resolves.toEqual({ keys: [{ kty: "RSA", kid: "key-1" }] });
    await expect(
      new FetchOidcProvider(async () =>
        response({ keys: "invalid" }),
      ).fetchJwks("https://issuer.example/jwks"),
    ).resolves.toBeNull();
  });
  it("posts the authorization code form and returns only a valid id token", async () => {
    let request: Request | null = null;
    const provider = new FetchOidcProvider(async (input, init) => {
      request = new Request(input, init);
      return response({ id_token: "signed-token" });
    });
    await expect(
      provider.exchangeAuthorizationCode({
        tokenEndpoint: "https://issuer.example/token",
        code: "code",
        codeVerifier: "verifier",
        redirectUri: "https://app.example/callback",
        clientId: "client-1",
        clientSecret: "secret",
      }),
    ).resolves.toEqual({ idToken: "signed-token" });
    expect(request?.method).toBe("POST");
    expect(request?.headers.get("content-type")).toContain(
      "application/x-www-form-urlencoded",
    );
    expect(await request?.text()).toContain("client_secret=secret");
    await expect(
      new FetchOidcProvider(async () =>
        response({}, 200),
      ).exchangeAuthorizationCode({
        tokenEndpoint: "https://issuer.example/token",
        code: "code",
        codeVerifier: "verifier",
        redirectUri: "https://app.example/callback",
        clientId: "client-1",
        clientSecret: "secret",
      }),
    ).resolves.toBeNull();
    await expect(
      new FetchOidcProvider(async () =>
        response({}, 503),
      ).exchangeAuthorizationCode({
        tokenEndpoint: "https://issuer.example/token",
        code: "code",
        codeVerifier: "verifier",
        redirectUri: "https://app.example/callback",
        clientId: "client-1",
        clientSecret: "secret",
      }),
    ).resolves.toBeNull();
  });
  it("logs the cause once when a provider operation fails over HTTP or by a thrown error", async () => {
    const clientSecret = "client-secret-value";
    const authorizationCode = "authorization-code-value";
    const operations = [
      (provider: FetchOidcProvider) =>
        provider.discover("https://issuer.example"),
      (provider: FetchOidcProvider) =>
        provider.fetchJwks("https://issuer.example/jwks"),
      (provider: FetchOidcProvider) =>
        provider.exchangeAuthorizationCode({
          tokenEndpoint: "https://issuer.example/token",
          code: authorizationCode,
          codeVerifier: "verifier",
          redirectUri: "https://app.example/callback",
          clientId: "client-1",
          clientSecret,
        }),
    ];
    const failures = [
      {
        fetchFunction: async () => response({}, 500),
        expectedCause: "500",
      },
      {
        fetchFunction: async (): Promise<Response> => {
          throw new TypeError("fetch failed");
        },
        expectedCause: "TypeError",
      },
    ];
    for (const operation of operations) {
      for (const failure of failures) {
        const consoleError = vi
          .spyOn(console, "error")
          .mockImplementation(() => undefined);
        try {
          const provider = new FetchOidcProvider(failure.fetchFunction);
          await expect(operation(provider)).resolves.toBeNull();
          expect(consoleError).toHaveBeenCalledTimes(1);
          expect(consoleError.mock.calls[0]).toHaveLength(1);
          const logged = String(consoleError.mock.calls[0]?.[0] ?? "");
          expect(logged).toContain(failure.expectedCause);
          expect(logged).not.toContain(clientSecret);
          expect(logged).not.toContain(authorizationCode);
        } finally {
          consoleError.mockRestore();
        }
      }
    }
  });
  it("logs the SyntaxError when discovery returns a non-JSON body", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const provider = new FetchOidcProvider(
        async () =>
          new Response("<html>not json</html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
      );
      await expect(
        provider.discover("https://issuer.example"),
      ).resolves.toBeNull();
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError.mock.calls[0]).toHaveLength(1);
      expect(String(consoleError.mock.calls[0]?.[0] ?? "")).toContain(
        "SyntaxError",
      );
    } finally {
      consoleError.mockRestore();
    }
  });
  it("calls the fetch function with the global object as receiver, as workerd requires", async () => {
    const requiresGlobalReceiver = function (this: unknown) {
      if (this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(
        response({
          issuer: "https://issuer.example",
          authorization_endpoint: "https://issuer.example/auth",
          token_endpoint: "https://issuer.example/token",
          jwks_uri: "https://issuer.example/jwks",
        }),
      );
    };
    const provider = new FetchOidcProvider(
      requiresGlobalReceiver as typeof fetch,
    );
    await expect(provider.discover("https://issuer.example")).resolves.toEqual({
      issuer: "https://issuer.example",
      authorizationEndpoint: "https://issuer.example/auth",
      tokenEndpoint: "https://issuer.example/token",
      jwksUri: "https://issuer.example/jwks",
    });
  });
});
