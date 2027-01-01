import { describe, expect, it } from "vitest";
import type {
  TenantDataRepository,
  TenantDataTable,
} from "./adapter-interface/repository/TenantDataRepository";
import type {
  TenantRecord,
  TenantRepository,
} from "./adapter-interface/repository/TenantRepository";
import { exportTenantData } from "./ExportTenantData";

const end = "2026-01-01T00:00:00.000Z";
const now = (days: number) =>
  new Date(Date.parse(end) + days * 86400000).toISOString();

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

class InMemoryTenantDataRepository implements TenantDataRepository {
  constructor(readonly tables: TenantDataTable[]) {}
  async exportTables() {
    return this.tables;
  }
  async deleteTenantData() {}
}

const tenant = (contractEndedAt: string | null): TenantRecord => ({
  id: "tenant-1",
  name: "Example Corp",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
  contractEndedAt,
});
const dependencies = (contractEndedAt: string | null) => ({
  tenants: new InMemoryTenantRepository([tenant(contractEndedAt)]),
  tenantData: new InMemoryTenantDataRepository([
    {
      name: "users",
      columns: ["id", "display_name", "password_hash", "note"],
      rows: [["user-1", "Example Corp", "secret", 'a,b"c']],
    },
  ]),
});

describe("exportTenantData", () => {
  it("returns the owner result for contract and retention boundary cases", async () => {
    const cases = [
      { name: "89 days", days: 89, kind: "exported" },
      { name: "90 days", days: 90, kind: "exported" },
      { name: "91 days", days: 91, kind: "retentionEnded" },
    ] as const;
    for (const testCase of cases) {
      const result = await exportTenantData(dependencies(end), {
        tenantId: "tenant-1",
        actorIsOwner: true,
        nowIso: now(testCase.days),
      });
      expect(result.kind, testCase.name).toBe(testCase.kind);
    }
  });

  it("exports an active tenant and forbids a non-owner", async () => {
    await expect(
      exportTenantData(dependencies(null), {
        tenantId: "tenant-1",
        actorIsOwner: true,
        nowIso: now(0),
      }),
    ).resolves.toMatchObject({ kind: "exported" });
    await expect(
      exportTenantData(dependencies(null), {
        tenantId: "tenant-1",
        actorIsOwner: false,
        nowIso: now(0),
      }),
    ).resolves.toEqual({ kind: "forbidden" });
  });

  it("quotes RFC 4180 fields and removes password_hash from CSV headers", async () => {
    const result = await exportTenantData(dependencies(null), {
      tenantId: "tenant-1",
      actorIsOwner: true,
      nowIso: now(0),
    });
    expect(result).toEqual({
      kind: "exported",
      files: [
        {
          tableName: "users",
          csv: 'id,display_name,note\nuser-1,Example Corp,"a,b""c"\n',
        },
      ],
    });
    expect(
      result.kind === "exported" ? result.files[0]?.csv : "",
    ).not.toContain("password_hash");
  });
  it("exports identity providers without secrets and exports only safe login attempt fields", async () => {
    const base = dependencies(null);
    const result = await exportTenantData(
      {
        tenants: base.tenants,
        tenantData: new InMemoryTenantDataRepository([
          {
            name: "tenant_identity_providers",
            columns: [
              "tenant_id",
              "issuer",
              "client_id",
              "client_secret_ciphertext",
              "client_secret_iv",
              "enforce_sso",
              "updated_at",
            ],
            rows: [
              [
                "tenant-1",
                "https://idp.example",
                "client-1",
                "ciphertext",
                "iv",
                1,
                "2026-01-01T00:00:00.000Z",
              ],
            ],
          },
          {
            name: "sso_login_attempts",
            columns: [
              "state_hash",
              "tenant_id",
              "nonce",
              "code_verifier",
              "expires_at",
            ],
            rows: [
              [
                "state-hash",
                "tenant-1",
                "nonce",
                "code-verifier",
                "2026-01-01T00:05:00.000Z",
              ],
            ],
          },
        ]),
      },
      { tenantId: "tenant-1", actorIsOwner: true, nowIso: now(0) },
    );

    expect(result).toEqual({
      kind: "exported",
      files: [
        {
          tableName: "tenant_identity_providers",
          csv: "tenant_id,issuer,client_id,enforce_sso,updated_at\ntenant-1,https://idp.example,client-1,1,2026-01-01T00:00:00.000Z\n",
        },
        {
          tableName: "sso_login_attempts",
          csv: "state_hash,tenant_id,expires_at\nstate-hash,tenant-1,2026-01-01T00:05:00.000Z\n",
        },
      ],
    });
    expect(result.kind).toBe("exported");
    const exportedCsv =
      result.kind === "exported"
        ? result.files.map((file) => file.csv).join("\n")
        : "";
    expect(exportedCsv).not.toContain("nonce");
    expect(exportedCsv).not.toContain("code-verifier");
  });
  it("neutralizes spreadsheet formulas in exported text cells", async () => {
    const notes = [
      '=HYPERLINK("http://x")',
      "+1+2",
      "-3",
      "@SUM(A1)",
      "\tcmd",
      "plain",
    ];
    const base = dependencies(null);
    const result = await exportTenantData(
      {
        tenants: base.tenants,
        tenantData: new InMemoryTenantDataRepository([
          {
            name: "users",
            columns: ["id", "note"],
            rows: notes.map((note, index) => [`user-${index}`, note]),
          },
        ]),
      },
      { tenantId: "tenant-1", actorIsOwner: true, nowIso: now(0) },
    );
    const csv = result.kind === "exported" ? result.files[0]?.csv : "";
    expect(csv).toContain("'+1+2");
    expect(csv).toContain("'-3");
    expect(csv).toContain("'@SUM(A1)");
    expect(csv).toContain("'\tcmd");
    expect(csv).toContain("plain");
  });
  it("neutralizes a cell that starts with a line feed", async () => {
    const base = dependencies(null);
    const result = await exportTenantData(
      {
        tenants: base.tenants,
        tenantData: new InMemoryTenantDataRepository([
          {
            name: "users",
            columns: ["id", "note"],
            rows: [["user-1", "\nfoo"]],
          },
        ]),
      },
      { tenantId: "tenant-1", actorIsOwner: true, nowIso: now(0) },
    );
    const csv = result.kind === "exported" ? result.files[0]?.csv : "";
    expect(csv).toContain("'\nfoo");
  });
});
