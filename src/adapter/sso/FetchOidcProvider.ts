import type {
  OidcDiscoveryDocument,
  OidcJwkSet,
  OidcProviderPort,
} from "../../domain/usecase/adapter-interface/oidc/OidcProviderPort";

const textFields = (
  value: unknown,
  fields: string[],
): [string, string, string, string] | null => {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const values = fields.map((field) => record[field]);
  return values.every((field) => typeof field === "string" && field.length > 0)
    ? (values as [string, string, string, string])
    : null;
};
const describeFailure = (
  error: unknown,
  status: number | undefined,
): string => {
  const name = error instanceof Error ? error.name : typeof error;
  return status === undefined ? name : `HTTP ${status}, ${name}`;
};
export class FetchOidcProvider implements OidcProviderPort {
  // workerd rejects a fetch whose receiver is not the global object with
  // "Illegal invocation", and every call here passes the provider as `this`.
  private readonly fetchFunction: typeof fetch;
  constructor(fetchFunction: typeof fetch = fetch) {
    this.fetchFunction = fetchFunction.bind(globalThis);
  }
  async discover(issuer: string): Promise<OidcDiscoveryDocument | null> {
    let status: number | undefined;
    try {
      const response = await this.fetchFunction(
        `${issuer}/.well-known/openid-configuration`,
      );
      status = response.status;
      if (!response.ok) {
        console.error(`FetchOidcProvider.discover failed: HTTP ${status}`);
        return null;
      }
      const fields = textFields(await response.json(), [
        "issuer",
        "authorization_endpoint",
        "token_endpoint",
        "jwks_uri",
      ]);
      return fields
        ? {
            issuer: fields[0],
            authorizationEndpoint: fields[1],
            tokenEndpoint: fields[2],
            jwksUri: fields[3],
          }
        : null;
    } catch (error) {
      console.error(
        `FetchOidcProvider.discover failed: ${describeFailure(error, status)}`,
      );
      return null;
    }
  }
  async fetchJwks(jwksUri: string): Promise<OidcJwkSet | null> {
    let status: number | undefined;
    try {
      const response = await this.fetchFunction(jwksUri);
      status = response.status;
      if (!response.ok) {
        console.error(`FetchOidcProvider.fetchJwks failed: HTTP ${status}`);
        return null;
      }
      const value = await response.json();
      if (
        typeof value !== "object" ||
        value === null ||
        !Array.isArray((value as { keys?: unknown }).keys)
      )
        return null;
      return { keys: (value as { keys: OidcJwkSet["keys"] }).keys };
    } catch (error) {
      console.error(
        `FetchOidcProvider.fetchJwks failed: ${describeFailure(error, status)}`,
      );
      return null;
    }
  }
  async exchangeAuthorizationCode(input: {
    tokenEndpoint: string;
    code: string;
    codeVerifier: string;
    redirectUri: string;
    clientId: string;
    clientSecret: string;
  }): Promise<{ idToken: string } | null> {
    let status: number | undefined;
    try {
      const response = await this.fetchFunction(input.tokenEndpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: input.code,
          redirect_uri: input.redirectUri,
          client_id: input.clientId,
          client_secret: input.clientSecret,
          code_verifier: input.codeVerifier,
        }).toString(),
      });
      status = response.status;
      if (!response.ok) {
        console.error(
          `FetchOidcProvider.exchangeAuthorizationCode failed: HTTP ${status}`,
        );
        return null;
      }
      const value = await response.json();
      return typeof value === "object" &&
        value !== null &&
        typeof (value as { id_token?: unknown }).id_token === "string"
        ? { idToken: (value as { id_token: string }).id_token }
        : null;
    } catch (error) {
      console.error(
        `FetchOidcProvider.exchangeAuthorizationCode failed: ${describeFailure(error, status)}`,
      );
      return null;
    }
  }
}
