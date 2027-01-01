import type {
  TenantDataCell,
  TenantDataRepository,
  TenantDataTable,
} from "../../domain/usecase/adapter-interface/repository/TenantDataRepository";

export const tenantDataExportTableNames = [
  "tenants",
  "users",
  "tenant_identity_providers",
  "roles",
  "user_roles",
  "role_permissions",
  "account_invitations",
  "data_sources",
  "data_imports",
  "imported_rows",
  "questions",
  "answers",
  "citations",
  "terms",
  "rules",
  "spot_support_requests",
  "ai_usage",
  "ai_cap_notices",
  "audit_logs",
  "sso_login_attempts",
  "tenant_exports",
] as const;
const tenantTables = new Set([
  "tenants",
  "users",
  "tenant_identity_providers",
  "roles",
  "account_invitations",
  "data_sources",
  "data_imports",
  "imported_rows",
  "questions",
  "answers",
  "citations",
  "terms",
  "rules",
  "spot_support_requests",
  "ai_usage",
  "ai_cap_notices",
  "audit_logs",
  "tenant_exports",
]);
export const tenantDataDeletionStatements = [
  "DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE tenant_id=?)",
  "DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE tenant_id=?)",
  "DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE tenant_id=?)",
  "DELETE FROM citations WHERE tenant_id=?",
  "DELETE FROM answers WHERE tenant_id=?",
  "DELETE FROM spot_support_requests WHERE tenant_id=?",
  "DELETE FROM ai_usage WHERE tenant_id=?",
  "DELETE FROM ai_cap_notices WHERE tenant_id=?",
  "DELETE FROM imported_rows WHERE tenant_id=?",
  "DELETE FROM data_imports WHERE tenant_id=?",
  "DELETE FROM data_sources WHERE tenant_id=?",
  "DELETE FROM questions WHERE tenant_id=?",
  "DELETE FROM account_invitations WHERE tenant_id=?",
  "DELETE FROM audit_logs WHERE tenant_id=?",
  "DELETE FROM terms WHERE tenant_id=?",
  "DELETE FROM rules WHERE tenant_id=?",
  "DELETE FROM roles WHERE tenant_id=?",
  "DELETE FROM users WHERE tenant_id=?",
  "DELETE FROM tenant_identity_providers WHERE tenant_id=?",
  "DELETE FROM sso_login_attempts WHERE tenant_id=?",
  "DELETE FROM tenant_exports WHERE tenant_id=?",
  "DELETE FROM tenants WHERE id=?",
] as const;
export class D1TenantDataRepository implements TenantDataRepository {
  constructor(private readonly database: D1Database) {}
  async exportTables(tenantId: string): Promise<TenantDataTable[]> {
    const tables: TenantDataTable[] = [];
    for (const name of tenantDataExportTableNames) {
      const info = await this.database
        .prepare(`PRAGMA table_info(${name})`)
        .all<{ name: string }>();
      const columns = info.results
        .map((column) => column.name)
        .filter(
          (column) =>
            name !== "sso_login_attempts" ||
            ["state_hash", "tenant_id", "expires_at"].includes(column),
        );
      const query =
        name === "tenants"
          ? "SELECT * FROM tenants WHERE id=?"
          : name === "sso_login_attempts"
            ? "SELECT state_hash,tenant_id,expires_at FROM sso_login_attempts WHERE tenant_id=?"
            : tenantTables.has(name)
              ? `SELECT * FROM ${name} WHERE tenant_id=?`
              : name === "user_roles"
                ? "SELECT ur.* FROM user_roles ur JOIN users u ON u.id=ur.user_id WHERE u.tenant_id=?"
                : "SELECT rp.* FROM role_permissions rp JOIN roles r ON r.id=rp.role_id WHERE r.tenant_id=?";
      const rows = await this.database
        .prepare(query)
        .bind(tenantId)
        .all<Record<string, TenantDataCell>>();
      tables.push({
        name,
        columns,
        rows: rows.results.map((row) =>
          columns.map((column) => row[column] ?? null),
        ),
      });
    }
    return tables;
  }
  async deleteTenantData(tenantId: string, deletedAtIso: string) {
    await this.database.batch(
      tenantDataDeletionStatements
        .map((sql) => this.database.prepare(sql).bind(tenantId))
        .concat(
          this.database
            .prepare(
              "INSERT INTO deleted_tenant_records (tenant_id, deleted_at) VALUES (?,?)",
            )
            .bind(tenantId, deletedAtIso),
        ),
    );
  }
}
