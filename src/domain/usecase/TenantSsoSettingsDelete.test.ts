import { describe, expect, it } from "vitest";
import type {
  AuditLogRecord,
  AuditLogRepository,
} from "./adapter-interface/repository/AuditLogRepository";
import type {
  TenantIdentityProviderRecord,
  TenantIdentityProviderRepository,
} from "./adapter-interface/repository/TenantIdentityProviderRepository";
import { deleteTenantSsoSettings } from "./TenantSsoSettingsDelete";

class Providers implements TenantIdentityProviderRepository {
  records: TenantIdentityProviderRecord[] = [];
  async findByTenantId(id: string) {
    return this.records.find((record) => record.tenantId === id) ?? null;
  }
  async save(record: TenantIdentityProviderRecord) {
    this.records.push(record);
  }
  async delete(tenantId: string) {
    this.records = this.records.filter(
      (record) => record.tenantId !== tenantId,
    );
  }
}
class Audit implements AuditLogRepository {
  records: AuditLogRecord[] = [];
  async save(record: AuditLogRecord) {
    this.records.push(record);
  }
}

const nowIso = "2026-01-01T00:00:00.000Z";
const storedRecord = (tenantId: string): TenantIdentityProviderRecord => ({
  tenantId,
  issuer: "https://issuer.example",
  clientId: "client-1",
  clientSecretCiphertext: "cipher-secret-value",
  clientSecretIv: "iv-secret-value",
  enforceSso: true,
  updatedAt: "2025-12-01T00:00:00.000Z",
});

describe("deleteTenantSsoSettings", () => {
  it("removes only the target tenant's provider and audits the deletion only when a row existed", async () => {
    const cases = [
      {
        name: "configured tenant",
        seeded: ["tenant-1", "tenant-2"],
        remaining: ["tenant-2"],
        auditCount: 1,
      },
      {
        name: "unconfigured tenant",
        seeded: ["tenant-2"],
        remaining: ["tenant-2"],
        auditCount: 0,
      },
    ] as const;
    for (const testCase of cases) {
      const providers = new Providers();
      const audit = new Audit();
      for (const tenantId of testCase.seeded)
        await providers.save(storedRecord(tenantId));
      const result = await deleteTenantSsoSettings(
        { identityProviders: providers, audit },
        { tenantId: "tenant-1", nowIso, actorUserId: "owner-1" },
      );
      expect(result, testCase.name).toEqual({ ok: true });
      expect(
        providers.records.map((record) => record.tenantId),
        testCase.name,
      ).toEqual(testCase.remaining);
      expect(audit.records.length, testCase.name).toBe(testCase.auditCount);
    }
  });
  it("audits the deletion with the tenant, the actor and the time, and never with secret material", async () => {
    const providers = new Providers();
    const audit = new Audit();
    await providers.save(storedRecord("tenant-1"));
    await deleteTenantSsoSettings(
      { identityProviders: providers, audit },
      { tenantId: "tenant-1", nowIso, actorUserId: "owner-1" },
    );
    expect(audit.records).toEqual([
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: "owner-1",
        action: "tenant.sso.delete",
        occurredAt: nowIso,
      }),
    ]);
    const serialized = JSON.stringify(audit.records);
    expect(serialized).not.toContain("cipher-secret-value");
    expect(serialized).not.toContain("iv-secret-value");
  });
});
