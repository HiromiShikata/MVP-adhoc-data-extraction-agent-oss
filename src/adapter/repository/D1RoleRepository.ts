import type {
  RoleRecord,
  RoleRepository,
} from "../../domain/usecase/adapter-interface/repository/RoleRepository";
export class D1RoleRepository implements RoleRepository {
  constructor(private readonly database: D1Database) {}
  private async map(row: Record<string, unknown>): Promise<RoleRecord> {
    const grants = await this.database
      .prepare(
        "SELECT permission_code,data_source_id FROM role_permissions WHERE role_id=?",
      )
      .bind(String(row.id))
      .all<{ permission_code: string; data_source_id: string | null }>();
    return {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      name: String(row.name),
      isOwner: Number(row.is_owner) === 1,
      grants: grants.results.map((g) => ({
        code: g.permission_code,
        dataSourceId: g.data_source_id,
      })),
    };
  }
  async save(value: RoleRecord) {
    await this.database
      .prepare(
        "INSERT INTO roles (id,tenant_id,name,is_owner) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,is_owner=excluded.is_owner",
      )
      .bind(value.id, value.tenantId, value.name, value.isOwner ? 1 : 0)
      .run();
    await this.database
      .prepare("DELETE FROM role_permissions WHERE role_id=?")
      .bind(value.id)
      .run();
    for (const grant of value.grants)
      await this.database
        .prepare(
          "INSERT INTO role_permissions (role_id,permission_code,data_source_id) VALUES (?,?,?)",
        )
        .bind(value.id, grant.code, grant.dataSourceId)
        .run();
  }
  async findById(id: string) {
    const row = await this.database
      .prepare("SELECT * FROM roles WHERE id=?")
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async listByTenant(tenantId: string) {
    const rows = await this.database
      .prepare("SELECT * FROM roles WHERE tenant_id=?")
      .bind(tenantId)
      .all<Record<string, unknown>>();
    return Promise.all(rows.results.map((r) => this.map(r)));
  }
  async listForUser(userId: string) {
    const rows = await this.database
      .prepare(
        "SELECT r.* FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=?",
      )
      .bind(userId)
      .all<Record<string, unknown>>();
    return Promise.all(rows.results.map((r) => this.map(r)));
  }
  async assign(userId: string, roleId: string) {
    await this.database
      .prepare(
        "INSERT OR IGNORE INTO user_roles (user_id,role_id) VALUES (?,?)",
      )
      .bind(userId, roleId)
      .run();
  }
}
