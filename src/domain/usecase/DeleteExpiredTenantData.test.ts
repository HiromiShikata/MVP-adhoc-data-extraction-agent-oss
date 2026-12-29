import { describe, expect, it } from "vitest";
import type { TenantDataRepository } from "./adapter-interface/repository/TenantDataRepository";
import type { TenantFileRepository } from "./adapter-interface/repository/TenantFileRepository";
import type {
  TenantRecord,
  TenantRepository,
} from "./adapter-interface/repository/TenantRepository";
import { deleteExpiredTenantData } from "./DeleteExpiredTenantData";

const end = "2026-01-01T00:00:00.000Z";
const nowIso = new Date(Date.parse(end) + 91 * 86400000).toISOString();
const tenant = (id: string, contractEndedAt: string | null): TenantRecord => ({
  id,
  name: "Example Corp",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
  contractEndedAt,
});

class InMemoryTenantRepository implements TenantRepository {
  constructor(readonly records: TenantRecord[]) {}
  async save(record: TenantRecord) {
    this.records.push(record);
  }
  async findById(id: string) {
    return this.records.find((record) => record.id === id) ?? null;
  }
  async list() {
    return [...this.records];
  }
}
class RecordingTenantDataRepository implements TenantDataRepository {
  readonly calls: string[] = [];
  constructor(readonly failingTenantId?: string) {}
  async exportTables() {
    return [];
  }
  async deleteTenantData(tenantId: string, deletedAtIso: string) {
    this.calls.push(`data:${tenantId}:${deletedAtIso}`);
    if (tenantId === this.failingTenantId)
      throw new Error(`data failure: ${tenantId}`);
  }
}
class RecordingTenantFileRepository implements TenantFileRepository {
  readonly calls: string[] = [];
  constructor(readonly failingTenantId?: string) {}
  async deleteTenantFiles(tenantId: string) {
    this.calls.push(`files:${tenantId}`);
    if (tenantId === this.failingTenantId)
      throw new Error(`file failure: ${tenantId}`);
    return 1;
  }
}

const run = async (records: TenantRecord[], failingTenantId?: string) => {
  const tenantFiles = new RecordingTenantFileRepository(failingTenantId);
  const tenantData = new RecordingTenantDataRepository(failingTenantId);
  const result = await deleteExpiredTenantData(
    {
      tenants: new InMemoryTenantRepository(records),
      tenantData,
      tenantFiles,
    },
    nowIso,
  );
  return { result, tenantFiles, tenantData };
};

describe("deleteExpiredTenantData", () => {
  it("leaves contract and retention tenants untouched at 89 and 90 days", async () => {
    const cases = [
      {
        id: "tenant-89",
        endedAt: new Date(Date.parse(end) + 89 * 86400000).toISOString(),
      },
      {
        id: "tenant-90",
        endedAt: new Date(Date.parse(end) + 90 * 86400000).toISOString(),
      },
      { id: "tenant-active", endedAt: null },
    ];
    const { result, tenantFiles, tenantData } = await run(cases);
    expect(result.deletedTenantIds).toEqual([]);
    expect(tenantFiles.calls).toEqual([]);
    expect(tenantData.calls).toEqual([]);
  });

  it("deletes files before D1 data at 91 days", async () => {
    const { result, tenantFiles, tenantData } = await run([
      tenant("tenant-91", end),
    ]);
    expect(result.deletedTenantIds).toEqual(["tenant-91"]);
    expect([...tenantFiles.calls, ...tenantData.calls]).toEqual([
      "files:tenant-91",
      `data:tenant-91:${nowIso}`,
    ]);
  });

  it("continues after a tenant fails and throws every deletion error", async () => {
    const secondTenant = tenant("tenant-ok", end);
    const firstTenant = tenant("tenant-fails", end);
    const tenantFiles = new RecordingTenantFileRepository("tenant-fails");
    const tenantData = new RecordingTenantDataRepository("tenant-fails");
    await expect(
      deleteExpiredTenantData(
        {
          tenants: new InMemoryTenantRepository([firstTenant, secondTenant]),
          tenantData,
          tenantFiles,
        },
        nowIso,
      ),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof AggregateError &&
        error.errors.length === 1 &&
        error.errors[0] instanceof Error &&
        error.errors[0].message.includes("tenant-fails")
      );
    });
    expect(tenantFiles.calls).toEqual([
      "files:tenant-fails",
      "files:tenant-ok",
    ]);
    expect(tenantData.calls).toEqual([`data:tenant-ok:${nowIso}`]);
  });
});
