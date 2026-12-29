import { describe, expect, it } from "vitest";
import type { TenantExport } from "../tenant/tenantExport";
import type { TenantDataRepository } from "./adapter-interface/repository/TenantDataRepository";
import type { TenantExportFileRepository } from "./adapter-interface/repository/TenantExportFileRepository";
import type { TenantExportRepository } from "./adapter-interface/repository/TenantExportRepository";
import type { TenantRecord } from "./adapter-interface/repository/TenantRepository";
import { createTenantExport } from "./TenantExportCreate";

const contractEndedAt = "2026-01-01T00:00:00.000Z";
const dayAfterContractEnd = (days: number) =>
  new Date(Date.parse(contractEndedAt) + days * 86400000).toISOString();

const fakes = (options: {
  contractEndedAt: string | null;
  failPut?: boolean;
}) => {
  const tenants = new Map<string, TenantRecord>([
    [
      "tenant-1",
      {
        id: "tenant-1",
        name: "Example Corp",
        suspended: false,
        monthlyAiCapUsdMicros: 1,
        contractEndedAt: options.contractEndedAt,
      },
    ],
  ]);
  const exports = new Map<string, TenantExport>();
  const files = new Map<string, Uint8Array>();
  const tenantData: Pick<TenantDataRepository, "exportTables"> = {
    exportTables: async () => [
      {
        name: "users",
        columns: ["id", "display_name", "password_hash"],
        rows: [["user-1", '=HYPERLINK("x")', "secret-hash"]],
      },
    ],
  };
  const exportRepository: TenantExportRepository = {
    save: async (value) => {
      exports.set(value.id, value);
    },
    findById: async (tenantId, exportId) => {
      const found = exports.get(exportId);
      return found && found.tenantId === tenantId ? found : null;
    },
    listByTenant: async (tenantId) =>
      [...exports.values()].filter((value) => value.tenantId === tenantId),
  };
  const fileRepository: TenantExportFileRepository = {
    put: async (key, bytes) => {
      if (options.failPut) throw new Error("R2 unavailable");
      files.set(key, bytes);
    },
    get: async (key) => files.get(key) ?? null,
  };
  return {
    dependencies: {
      tenants: {
        save: async () => undefined,
        findById: async (id: string) => tenants.get(id) ?? null,
        list: async () => [...tenants.values()],
      },
      tenantData: tenantData as TenantDataRepository,
      exports: exportRepository,
      files: fileRepository,
      newId: () => "export-1",
    },
    exports,
    files,
  };
};

describe("createTenantExport", () => {
  it.each([
    {
      name: "a non-owner",
      actorIsOwner: false,
      nowIso: dayAfterContractEnd(0),
      expected: { kind: "forbidden" },
    },
    {
      name: "a tenant 91 days after the contract ended",
      actorIsOwner: true,
      nowIso: dayAfterContractEnd(91),
      expected: { kind: "retentionEnded" },
    },
  ])(
    "refuses $name and writes nothing",
    async ({ actorIsOwner, nowIso, expected }) => {
      const { dependencies, exports, files } = fakes({ contractEndedAt });
      const result = await createTenantExport(dependencies, {
        tenantId: "tenant-1",
        actorIsOwner,
        nowIso,
      });
      expect(result).toEqual(expected);
      expect(exports.size).toBe(0);
      expect(files.size).toBe(0);
    },
  );

  it("creates a completed export that expires 90 days after creation and stores a ZIP of the CSV tables", async () => {
    const { dependencies, exports, files } = fakes({ contractEndedAt: null });
    const createdAt = dayAfterContractEnd(10);
    const result = await createTenantExport(dependencies, {
      tenantId: "tenant-1",
      actorIsOwner: true,
      nowIso: createdAt,
    });
    expect(result).toEqual({
      kind: "created",
      export: {
        id: "export-1",
        tenantId: "tenant-1",
        status: "completed",
        createdAt,
        expiresAt: dayAfterContractEnd(100),
        fileKey: "tenants/tenant-1/exports/export-1.zip",
      },
    });
    expect(exports.get("export-1")?.status).toBe("completed");
    const archive = new TextDecoder("latin1").decode(
      files.get("tenants/tenant-1/exports/export-1.zip") ?? new Uint8Array(),
    );
    expect(archive.startsWith("PK\u0003\u0004")).toBe(true);
    expect(archive).toContain("users.csv");
    expect(archive).toContain("id,display_name\n");
    expect(archive).toContain('user-1,"\'=HYPERLINK(""x"")"');
    expect(archive).not.toContain("secret-hash");
  });

  it("leaves the export in creating and never completes it when the file write fails", async () => {
    const { dependencies, exports } = fakes({
      contractEndedAt: null,
      failPut: true,
    });
    await expect(
      createTenantExport(dependencies, {
        tenantId: "tenant-1",
        actorIsOwner: true,
        nowIso: dayAfterContractEnd(10),
      }),
    ).rejects.toThrow("R2 unavailable");
    expect(exports.get("export-1")?.status).toBe("creating");
  });
});
