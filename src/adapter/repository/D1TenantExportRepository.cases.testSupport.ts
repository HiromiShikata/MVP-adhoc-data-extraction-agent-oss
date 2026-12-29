import { expect, it } from "vitest";
import type { TenantExport } from "../../domain/tenant/tenantExport";
import { D1TenantExportRepository } from "./D1TenantExportRepository";

const exportRecord = (
  overrides: Partial<TenantExport> & Pick<TenantExport, "id" | "tenantId">,
): TenantExport => ({
  status: "creating",
  createdAt: "2026-12-01T00:00:00.000Z",
  expiresAt: "2027-03-01T00:00:00.000Z",
  fileKey: `tenants/${overrides.tenantId}/exports/${overrides.id}.zip`,
  ...overrides,
});

export const defineD1TenantExportRepositoryCases = (
  getDatabase: () => D1Database,
) => {
  it("saves an export, completes it in place, and lists only its tenant's exports newest first", async () => {
    const database = getDatabase();
    const repository = new D1TenantExportRepository(database);
    const older = exportRecord({
      id: "older",
      tenantId: "tenant-1",
      createdAt: "2026-12-01T00:00:00.000Z",
    });
    const newer = exportRecord({
      id: "newer",
      tenantId: "tenant-1",
      createdAt: "2026-12-05T00:00:00.000Z",
    });
    await repository.save(older);
    await repository.save(newer);
    await repository.save(
      exportRecord({ id: "foreign", tenantId: "tenant-2" }),
    );
    await repository.save({ ...newer, status: "completed" });

    expect(await repository.findById("tenant-1", "newer")).toEqual({
      ...newer,
      status: "completed",
    });
    expect(await repository.findById("tenant-2", "newer")).toBeNull();
    expect(
      (await repository.listByTenant("tenant-1")).map((item) => [
        item.id,
        item.status,
      ]),
    ).toEqual([
      ["newer", "completed"],
      ["older", "creating"],
    ]);
  }, 30_000);
};
