import { expect, it } from "vitest";
import { D1SsoLoginAttemptRepository } from "./D1SsoLoginAttemptRepository";
import { D1TenantIdentityProviderRepository } from "./D1TenantIdentityProviderRepository";

export const defineD1SsoRepositoryCases = (getDatabase: () => D1Database) => {
  it("persists identity providers and one-time login attempts through D1", async () => {
    const database = getDatabase();
    const providers = new D1TenantIdentityProviderRepository(database);
    const attempts = new D1SsoLoginAttemptRepository(database);
    await providers.save({
      tenantId: "tenant-1",
      issuer: "https://issuer.example",
      clientId: "client-1",
      clientSecretCiphertext: "cipher",
      clientSecretIv: "iv",
      enforceSso: true,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await expect(providers.findByTenantId("tenant-1")).resolves.toEqual({
      tenantId: "tenant-1",
      issuer: "https://issuer.example",
      clientId: "client-1",
      clientSecretCiphertext: "cipher",
      clientSecretIv: "iv",
      enforceSso: true,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await attempts.save({
      stateHash: "hash",
      tenantId: "tenant-1",
      nonce: "nonce",
      codeVerifier: "verifier",
      expiresAt: "2026-01-01T00:10:00.000Z",
    });
    await expect(attempts.findByStateHash("hash")).resolves.toMatchObject({
      tenantId: "tenant-1",
      nonce: "nonce",
    });
    await attempts.deleteByStateHash("hash");
    await expect(attempts.findByStateHash("hash")).resolves.toBeNull();
  });

  it("deletes only the given tenant's identity provider and tolerates a tenant with none", async () => {
    const database = getDatabase();
    const providers = new D1TenantIdentityProviderRepository(database);
    const remaining = {
      tenantId: "tenant-2",
      issuer: "https://issuer-2.example",
      clientId: "client-2",
      clientSecretCiphertext: "cipher-2",
      clientSecretIv: "iv-2",
      enforceSso: false,
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    await providers.save({
      tenantId: "tenant-1",
      issuer: "https://issuer.example",
      clientId: "client-1",
      clientSecretCiphertext: "cipher",
      clientSecretIv: "iv",
      enforceSso: true,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    await providers.save(remaining);
    await expect(providers.delete("tenant-1")).resolves.toBeUndefined();
    await expect(providers.findByTenantId("tenant-1")).resolves.toBeNull();
    await expect(providers.findByTenantId("tenant-2")).resolves.toEqual(
      remaining,
    );
    await expect(
      providers.delete("tenant-without-provider"),
    ).resolves.toBeUndefined();
    await expect(providers.findByTenantId("tenant-2")).resolves.toEqual(
      remaining,
    );
  });
};
