export type OidcDiscoveryDocument = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
};

export type OidcJwkSet = { keys: (JsonWebKey & { kid?: string })[] };

export interface OidcProviderPort {
  discover(issuer: string): Promise<OidcDiscoveryDocument | null>;
  fetchJwks(jwksUri: string): Promise<OidcJwkSet | null>;
  exchangeAuthorizationCode(input: {
    tokenEndpoint: string;
    code: string;
    codeVerifier: string;
    redirectUri: string;
    clientId: string;
    clientSecret: string;
  }): Promise<{ idToken: string } | null>;
}
