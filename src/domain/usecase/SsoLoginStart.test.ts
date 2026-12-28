import { describe, expect, it } from "vitest";
import type { OidcProviderPort } from "./adapter-interface/oidc/OidcProviderPort";
import type {
  SsoLoginAttemptRecord,
  SsoLoginAttemptRepository,
} from "./adapter-interface/repository/SsoLoginAttemptRepository";
import type {
  TenantIdentityProviderRecord,
  TenantIdentityProviderRepository,
} from "./adapter-interface/repository/TenantIdentityProviderRepository";
import { startSsoLogin } from "./SsoLoginStart";

class Providers implements TenantIdentityProviderRepository {
  constructor(readonly record: TenantIdentityProviderRecord | null) {}
  async findByTenantId() {
    return this.record;
  }
  async save() {}
}
class Attempts implements SsoLoginAttemptRepository {
  readonly records: SsoLoginAttemptRecord[] = [];
  async save(record: SsoLoginAttemptRecord) {
    this.records.push(record);
  }
  async findByStateHash(hash: string) {
    return this.records.find((record) => record.stateHash === hash) ?? null;
  }
  async deleteByStateHash() {}
}
const provider = {
  tenantId: "tenant-1",
  issuer: "https://issuer.example",
  clientId: "client-1",
  clientSecretCiphertext: "c",
  clientSecretIv: "i",
  enforceSso: false,
  updatedAt: "now",
};
describe("startSsoLogin", () => {
  it("returns explicit configuration and discovery failures without saving an attempt", async () => {
    const cases = [
      {
        record: null,
        discovered: {
          issuer: "https://issuer.example",
          authorizationEndpoint: "https://issuer.example/auth",
          tokenEndpoint: "https://issuer.example/token",
          jwksUri: "https://issuer.example/jwks",
        } as const,
        reason: "sso_not_configured",
      },
      { record: provider, discovered: null, reason: "issuer_unreachable" },
    ] as const;
    for (const testCase of cases) {
      const attempts = new Attempts();
      const oidc: OidcProviderPort = {
        discover: async () => testCase.discovered,
        fetchJwks: async () => null,
        exchangeAuthorizationCode: async () => null,
      };
      await expect(
        startSsoLogin(
          { identityProviders: new Providers(testCase.record), attempts, oidc },
          {
            tenantId: "tenant-1",
            redirectUri: "https://app.example/api/sso/callback",
            nowIso: "2026-01-01T00:00:00.000Z",
          },
        ),
      ).resolves.toEqual({ ok: false, reason: testCase.reason });
      expect(attempts.records).toEqual([]);
    }
  });
  it("builds a PKCE authorization URL and stores a ten-minute one-time attempt", async () => {
    const attempts = new Attempts();
    const discovery = {
      issuer: provider.issuer,
      authorizationEndpoint: "https://issuer.example/auth",
      tokenEndpoint: "https://issuer.example/token",
      jwksUri: "https://issuer.example/jwks",
    };
    const oidc: OidcProviderPort = {
      discover: async () => discovery,
      fetchJwks: async () => null,
      exchangeAuthorizationCode: async () => null,
    };
    const result = await startSsoLogin(
      { identityProviders: new Providers(provider), attempts, oidc },
      {
        tenantId: "tenant-1",
        redirectUri: "https://app.example/api/sso/callback",
        nowIso: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const url = new URL(result.authorizationUrl);
    expect(url.origin + url.pathname).toBe(discovery.authorizationEndpoint);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: "code",
      client_id: "client-1",
      redirect_uri: "https://app.example/api/sso/callback",
      scope: "openid email",
      code_challenge_method: "S256",
    });
    expect(url.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("nonce")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("code_verifier")).toBeNull();
    expect(url.searchParams.get("code_challenge")).toMatch(
      /^[A-Za-z0-9_-]{43}$/,
    );
    expect(attempts.records).toHaveLength(1);
    expect(attempts.records[0]).toMatchObject({
      tenantId: "tenant-1",
      expiresAt: "2026-01-01T00:10:00.000Z",
    });
    expect(attempts.records[0]?.stateHash).toMatch(/^[0-9a-f]{64}$/);
  });
});
