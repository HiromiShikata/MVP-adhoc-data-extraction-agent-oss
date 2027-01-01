import { tenantDataPhaseAt } from "../tenant/tenantDataRetention";
import type { TenantDataRepository } from "./adapter-interface/repository/TenantDataRepository";
import type { TenantRepository } from "./adapter-interface/repository/TenantRepository";

type ExportDependencies = {
  tenants: TenantRepository;
  tenantData: TenantDataRepository;
};
type ExportInput = { tenantId: string; actorIsOwner: boolean; nowIso: string };
type ExportResult =
  | { kind: "forbidden" }
  | { kind: "retentionEnded" }
  | { kind: "exported"; files: { tableName: string; csv: string }[] };
const csvField = (value: unknown) => {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  const text =
    typeof value === "string" && /^[=+\-@\t\r\n]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const tableCsv = (
  columns: string[],
  rows: (string | number | boolean | null)[][],
) =>
  `${[columns.join(","), ...rows.map((row) => row.map(csvField).join(","))].join("\n")}\n`;

export const exportTenantData = async (
  dependencies: ExportDependencies,
  input: ExportInput,
): Promise<ExportResult> => {
  if (!input.actorIsOwner) return { kind: "forbidden" };
  const tenant = await dependencies.tenants.findById(input.tenantId);
  if (
    !tenant ||
    tenantDataPhaseAt(tenant.contractEndedAt, input.nowIso) === "deletable"
  )
    return { kind: "retentionEnded" };
  const files = (
    await dependencies.tenantData.exportTables(input.tenantId)
  ).map((table) => {
    const columns =
      table.name === "sso_login_attempts"
        ? table.columns.filter((column) =>
            ["state_hash", "tenant_id", "expires_at"].includes(column),
          )
        : table.columns.filter(
            (column) =>
              column !== "password_hash" &&
              column !== "token_hash" &&
              column !== "client_secret_ciphertext" &&
              column !== "client_secret_iv",
          );
    const indexes = columns.map((column) => table.columns.indexOf(column));
    return {
      tableName: table.name,
      csv: tableCsv(
        columns,
        table.rows.map((row) => indexes.map((index) => row[index] ?? null)),
      ),
    };
  });
  return { kind: "exported", files };
};
