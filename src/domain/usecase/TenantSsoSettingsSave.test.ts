import { describe, expect, it } from "vitest";
import type { SecretCipherPort } from "./adapter-interface/crypto/SecretCipherPort";
import type { OidcProviderPort } from "./adapter-interface/oidc/OidcProviderPort";
import type {
  AuditLogRecord,
  AuditLogRepository,
} from "./adapter-interface/repository/AuditLogRepository";
import type {
  TenantIdentityProviderRecord,
  TenantIdentityProviderRepository,
} from "./adapter-interface/repository/TenantIdentityProviderRepository";
import { saveTenantSsoSettings } from "./TenantSsoSettingsSave";

class Providers implements TenantIdentityProviderRepository {
  records: TenantIdentityProviderRecord[] = [];
  async findByTenantId(id: string) {
    return this.records.find((record) => record.tenantId === id) ?? null;
  }
  async save(record: TenantIdentityProviderRecord) {
    this.records.push(record);
  }
}
class Audit implements AuditLogRepository {
  records: AuditLogRecord[] = [];
  async save(record: AuditLogRecord) {
    this.records.push(record);
  }
}
const oidc = (
  discovered: {
    issuer: string;
    authorizationEndpoint: string;
    tokenEndpoint: string;
    jwksUri: string;
  } | null,
): OidcProviderPort => ({
  discover: async () => discovered,
  fetchJwks: async () => null,
  exchangeAuthorizationCode: async () => null,
});
const fakeCiphertext = (plainText: string): string => {
  let digest = 0;
  for (const character of plainText)
    digest = (digest * 31 + character.charCodeAt(0)) >>> 0;
  return `cipher:${digest.toString(16)}`;
};
const cipher: SecretCipherPort = {
  encrypt: async (plainText) => ({
    ciphertext: fakeCiphertext(plainText),
    iv: "iv",
  }),
  decrypt: async () => null,
};

describe("saveTenantSsoSettings", () => {
  it("returns each validation and reachability failure without persisting or auditing", async () => {
    const cases = [
      {
        name: "invalid issuer",
        issuer: "http://issuer.example",
        discovered: null,
        secret: "secret",
        reason: "invalid_issuer",
      },
      {
        name: "unreachable issuer",
        issuer: "https://issuer.example",
        discovered: null,
        secret: "secret",
        reason: "issuer_unreachable",
      },
    ] as const;
    for (const testCase of cases) {
      const providers = new Providers();
      const audit = new Audit();
      const result = await saveTenantSsoSettings(
        {
          identityProviders: providers,
          cipher,
          oidc: oidc(testCase.discovered),
          audit,
        },
        {
          tenantId: "tenant-1",
          issuer: testCase.issuer,
          clientId: "client-1",
          clientSecret: testCase.secret,
          enforceSso: false,
          nowIso: "2026-01-01T00:00:00.000Z",
          actorUserId: "owner-1",
        },
      );
      expect(result).toEqual({ ok: false, reason: testCase.reason });
      expect(providers.records).toEqual([]);
      expect(audit.records).toEqual([]);
    }
  });
  it("rejects discovery issuer mismatch and missing secret when retaining an absent secret", async () => {
    const discovered = {
      issuer: "https://different.example",
      authorizationEndpoint: "https://different.example/auth",
      tokenEndpoint: "https://different.example/token",
      jwksUri: "https://different.example/jwks",
    };
    const providers = new Providers();
    const audit = new Audit();
    await expect(
      saveTenantSsoSettings(
        { identityProviders: providers, cipher, oidc: oidc(discovered), audit },
        {
          tenantId: "tenant-1",
          issuer: "https://issuer.example",
          clientId: "client-1",
          clientSecret: "secret",
          enforceSso: false,
          nowIso: "2026-01-01T00:00:00.000Z",
          actorUserId: "owner-1",
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "invalid_issuer" });
    await expect(
      saveTenantSsoSettings(
        {
          identityProviders: providers,
          cipher,
          oidc: oidc({ ...discovered, issuer: "https://issuer.example" }),
          audit,
        },
        {
          tenantId: "tenant-1",
          issuer: "https://issuer.example",
          clientId: "client-1",
          clientSecret: null,
          enforceSso: true,
          nowIso: "2026-01-01T00:00:00.000Z",
          actorUserId: "owner-1",
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "client_secret_required" });
  });
  it("encrypts a supplied secret, saves settings, and audits without exposing plaintext", async () => {
    const providers = new Providers();
    const audit = new Audit();
    const discovered = {
      issuer: "https://issuer.example",
      authorizationEndpoint: "https://issuer.example/auth",
      tokenEndpoint: "https://issuer.example/token",
      jwksUri: "https://issuer.example/jwks",
    };
    await expect(
      saveTenantSsoSettings(
        { identityProviders: providers, cipher, oidc: oidc(discovered), audit },
        {
          tenantId: "tenant-1",
          issuer: discovered.issuer,
          clientId: "client-1",
          clientSecret: "plain-secret",
          enforceSso: true,
          nowIso: "2026-01-01T00:00:00.000Z",
          actorUserId: "owner-1",
        },
      ),
    ).resolves.toEqual({ ok: true });
    expect(providers.records[0]).toMatchObject({
      clientSecretCiphertext: fakeCiphertext("plain-secret"),
      clientSecretIv: "iv",
    });
    expect(JSON.stringify(providers.records[0])).not.toContain("plain-secret");
    expect(audit.records[0]).toMatchObject({
      tenantId: "tenant-1",
      userId: "owner-1",
      action: "tenant.sso.update",
      occurredAt: "2026-01-01T00:00:00.000Z",
    });
    expect(audit.records[0]?.detail).not.toContain("plain-secret");
  });
  it("retains the encrypted secret when clientSecret is null", async () => {
    const providers = new Providers();
    providers.records.push({
      tenantId: "tenant-1",
      issuer: "https://issuer.example",
      clientId: "old-client",
      clientSecretCiphertext: "ciphertext",
      clientSecretIv: "iv",
      enforceSso: false,
      updatedAt: "old",
    });
    const audit = new Audit();
    const discovered = {
      issuer: "https://issuer.example",
      authorizationEndpoint: "https://issuer.example/auth",
      tokenEndpoint: "https://issuer.example/token",
      jwksUri: "https://issuer.example/jwks",
    };
    await saveTenantSsoSettings(
      { identityProviders: providers, cipher, oidc: oidc(discovered), audit },
      {
        tenantId: "tenant-1",
        issuer: discovered.issuer,
        clientId: "new-client",
        clientSecret: null,
        enforceSso: true,
        nowIso: "2026-01-01T00:00:00.000Z",
        actorUserId: "owner-1",
      },
    );
    expect(providers.records.at(-1)).toMatchObject({
      clientSecretCiphertext: "ciphertext",
      clientSecretIv: "iv",
      clientId: "new-client",
    });
  });
});
