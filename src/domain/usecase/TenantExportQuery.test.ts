import { describe, expect, it } from "vitest";
import type { TenantExport } from "../tenant/tenantExport";
import type { TenantExportFileRepository } from "./adapter-interface/repository/TenantExportFileRepository";
import type { TenantExportRepository } from "./adapter-interface/repository/TenantExportRepository";
import type { TenantRepository } from "./adapter-interface/repository/TenantRepository";
import { getTenantExportFile, listTenantExports } from "./TenantExportQuery";

const day = (days: number) =>
  new Date(
    Date.parse("2026-01-01T00:00:00.000Z") + days * 86400000,
  ).toISOString();
const exportRecord = (
  overrides: Partial<TenantExport> & Pick<TenantExport, "id" | "tenantId">,
): TenantExport => ({
  status: "completed",
  createdAt: day(0),
  expiresAt: day(90),
  fileKey: `tenants/${overrides.tenantId}/exports/${overrides.id}.zip`,
  ...overrides,
});

const fixtures = () => {
  const records: TenantExport[] = [
    exportRecord({
      id: "old",
      tenantId: "tenant-1",
      createdAt: day(1),
      expiresAt: day(91),
    }),
    exportRecord({
      id: "new",
      tenantId: "tenant-1",
      createdAt: day(20),
      expiresAt: day(110),
    }),
    exportRecord({
      id: "other",
      tenantId: "tenant-2",
      createdAt: day(5),
      expiresAt: day(95),
    }),
    exportRecord({
      id: "running",
      tenantId: "tenant-1",
      status: "creating",
      createdAt: day(30),
      expiresAt: day(120),
    }),
    exportRecord({
      id: "expired",
      tenantId: "tenant-1",
      createdAt: day(-100),
      expiresAt: day(-10),
    }),
  ];
  const files = new Map<string, Uint8Array>([
    ["tenants/tenant-1/exports/new.zip", new Uint8Array([80, 75, 3, 4])],
  ]);
  const tenants = new Map([
    [
      "tenant-1",
      {
        id: "tenant-1",
        name: "Example Corp",
        suspended: false,
        monthlyAiCapUsdMicros: 1,
        contractEndedAt: null as string | null,
      },
    ],
  ]);
  const exportRepository: TenantExportRepository = {
    save: async () => undefined,
    findById: async (tenantId, exportId) =>
      records.find(
        (record) => record.id === exportId && record.tenantId === tenantId,
      ) ?? null,
    listByTenant: async (tenantId) =>
      records.filter((record) => record.tenantId === tenantId),
  };
  const fileRepository: TenantExportFileRepository = {
    put: async () => undefined,
    get: async (key) => files.get(key) ?? null,
  };
  const tenantRepository: TenantRepository = {
    save: async () => undefined,
    findById: async (id) => tenants.get(id) ?? null,
    list: async () => [...tenants.values()],
  };
  return {
    dependencies: {
      tenants: tenantRepository,
      exports: exportRepository,
      files: fileRepository,
    },
    tenants,
  };
};

describe("listTenantExports", () => {
  it("lists only the tenant's exports, newest first, and refuses non-owners", async () => {
    const { dependencies } = fixtures();
    const listed = await listTenantExports(dependencies, {
      tenantId: "tenant-1",
      actorIsOwner: true,
      nowIso: day(40),
    });
    expect(listed.kind).toBe("listed");
    expect(
      listed.kind === "listed" ? listed.exports.map((item) => item.id) : [],
    ).toEqual(["running", "new", "old", "expired"]);
    expect(
      await listTenantExports(dependencies, {
        tenantId: "tenant-1",
        actorIsOwner: false,
        nowIso: day(40),
      }),
    ).toEqual({ kind: "forbidden" });
  });
});

describe("getTenantExportFile", () => {
  it.each([
    {
      name: "a completed export within its expiry",
      exportId: "new",
      nowIso: day(40),
      expected: {
        kind: "file",
        fileName: "new.zip",
        bytes: new Uint8Array([80, 75, 3, 4]),
      },
    },
    {
      name: "an export still being created",
      exportId: "running",
      nowIso: day(40),
      expected: { kind: "notFound" },
    },
    {
      name: "an export of another tenant",
      exportId: "other",
      nowIso: day(40),
      expected: { kind: "notFound" },
    },
    {
      name: "an export past its expiry",
      exportId: "expired",
      nowIso: day(40),
      expected: { kind: "expired" },
    },
    {
      name: "an export whose file is missing",
      exportId: "old",
      nowIso: day(40),
      expected: { kind: "notFound" },
    },
  ])(
    "returns the right outcome for $name",
    async ({ exportId, nowIso, expected }) => {
      const { dependencies } = fixtures();
      expect(
        await getTenantExportFile(dependencies, {
          tenantId: "tenant-1",
          actorIsOwner: true,
          exportId,
          nowIso,
        }),
      ).toEqual(expected);
    },
  );

  it("refuses a non-owner and a tenant past its retention", async () => {
    const { dependencies, tenants } = fixtures();
    expect(
      await getTenantExportFile(dependencies, {
        tenantId: "tenant-1",
        actorIsOwner: false,
        exportId: "new",
        nowIso: day(40),
      }),
    ).toEqual({ kind: "forbidden" });
    tenants.set("tenant-1", {
      id: "tenant-1",
      name: "Example Corp",
      suspended: false,
      monthlyAiCapUsdMicros: 1,
      contractEndedAt: day(0),
    });
    expect(
      await getTenantExportFile(dependencies, {
        tenantId: "tenant-1",
        actorIsOwner: true,
        exportId: "new",
        nowIso: day(91),
      }),
    ).toEqual({ kind: "retentionEnded" });
  });
});
