import { describe, expect, it } from "vitest";
import { D1TenantDataRepository } from "./D1TenantDataRepository";

type RecordedStatement = {
  sql: string;
  parameters: unknown[];
};

const createDatabaseFake = (rejectBatch = false) => {
  const prepared: RecordedStatement[] = [];
  const batches: RecordedStatement[][] = [];
  const executed: RecordedStatement[] = [];
  const database = {
    prepare(sql: string) {
      return {
        bind(...parameters: unknown[]) {
          const statement = { sql, parameters };
          prepared.push(statement);
          return {
            ...statement,
            run: async () => {
              executed.push(statement);
              return {};
            },
          };
        },
      };
    },
    batch: async (statements: { sql: string; parameters: unknown[] }[]) => {
      batches.push([...statements]);
      if (rejectBatch) throw new Error("batch failed");
      return [];
    },
  } as unknown as D1Database;
  return { database, prepared, batches, executed };
};

const deletionSql = "DELETE FROM tenants WHERE id=?";
const tenantIdentityProvidersDeletionSql =
  "DELETE FROM tenant_identity_providers WHERE tenant_id=?";
const ssoLoginAttemptsDeletionSql =
  "DELETE FROM sso_login_attempts WHERE tenant_id=?";
const deletedTenantRecordSql =
  "INSERT INTO deleted_tenant_records (tenant_id, deleted_at) VALUES (?,?)";

describe("D1TenantDataRepository.deleteTenantData atomic deletion record", () => {
  it("includes the deleted_tenant_records insert in the tenant deletion batch", async () => {
    const fake = createDatabaseFake();
    const repository = new D1TenantDataRepository(fake.database);

    await repository.deleteTenantData(
      "tenant-target",
      "2026-04-02T00:00:00.000Z",
    );

    expect(fake.batches).toHaveLength(1);
    expect(fake.batches[0]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sql: deletionSql }),
        expect.objectContaining({
          sql: deletedTenantRecordSql,
          parameters: ["tenant-target", "2026-04-02T00:00:00.000Z"],
        }),
      ]),
    );
    expect(fake.executed).toEqual([]);
  });

  it("includes SSO table deletes in the tenant deletion batch", async () => {
    const fake = createDatabaseFake();
    const repository = new D1TenantDataRepository(fake.database);

    await repository.deleteTenantData(
      "tenant-target",
      "2026-04-02T00:00:00.000Z",
    );

    expect(fake.batches[0]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sql: tenantIdentityProvidersDeletionSql }),
        expect.objectContaining({ sql: ssoLoginAttemptsDeletionSql }),
      ]),
    );
  });

  it("does not execute a separate record insert after a rejected deletion batch", async () => {
    const fake = createDatabaseFake(true);
    const repository = new D1TenantDataRepository(fake.database);

    await expect(
      repository.deleteTenantData("tenant-target", "2026-04-02T00:00:00.000Z"),
    ).rejects.toThrow("batch failed");

    expect(fake.batches).toHaveLength(1);
    expect(fake.executed).toEqual([]);
  });
});
