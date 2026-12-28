import { describe, expect, it } from "vitest";
import type {
  TenantIdentityProviderRecord,
  TenantIdentityProviderRepository,
} from "./adapter-interface/repository/TenantIdentityProviderRepository";
import { isPasswordLoginBlockedBySso } from "./SsoPasswordLoginPolicy";

class Providers implements TenantIdentityProviderRepository {
  constructor(readonly record: TenantIdentityProviderRecord | null) {}
  async findByTenantId() {
    return this.record;
  }
  async save() {}
}
describe("isPasswordLoginBlockedBySso", () => {
  it("returns the policy result for super admins, missing tenants, missing providers, and enforcement", async () => {
    const cases = [
      { tenantId: null, isSuperAdmin: false, record: null, expected: false },
      {
        tenantId: "tenant-1",
        isSuperAdmin: true,
        record: { enforceSso: true },
        expected: false,
      },
      {
        tenantId: "tenant-1",
        isSuperAdmin: false,
        record: null,
        expected: false,
      },
      {
        tenantId: "tenant-1",
        isSuperAdmin: false,
        record: { enforceSso: false },
        expected: false,
      },
      {
        tenantId: "tenant-1",
        isSuperAdmin: false,
        record: { enforceSso: true },
        expected: true,
      },
    ] as const;
    for (const testCase of cases) {
      const record = testCase.record
        ? {
            tenantId: "tenant-1",
            issuer: "https://issuer.example",
            clientId: "client",
            clientSecretCiphertext: "c",
            clientSecretIv: "i",
            updatedAt: "now",
            ...testCase.record,
          }
        : null;
      await expect(
        isPasswordLoginBlockedBySso(
          { identityProviders: new Providers(record) },
          { tenantId: testCase.tenantId, isSuperAdmin: testCase.isSuperAdmin },
        ),
      ).resolves.toBe(testCase.expected);
    }
  });
});
