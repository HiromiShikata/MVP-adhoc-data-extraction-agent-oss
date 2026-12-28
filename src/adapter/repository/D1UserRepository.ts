import type {
  UserRecord,
  UserRepository,
} from "../../domain/usecase/adapter-interface/repository/UserRepository";
export class D1UserRepository implements UserRepository {
  constructor(private readonly database: D1Database) {}
  private map(row: Record<string, unknown>): UserRecord {
    return {
      id: String(row.id),
      tenantId:
        row.tenant_id === null ? (null as never) : String(row.tenant_id),
      email: String(row.email),
      displayName: String(row.display_name),
      passwordHash:
        row.password_hash === null ? null : String(row.password_hash),
      isSuperAdmin: Number(row.is_super_admin) === 1,
      suspended: Number(row.suspended) === 1,
    };
  }
  async findByEmail(email: string) {
    const row = await this.database
      .prepare("SELECT * FROM users WHERE email = ?")
      .bind(email)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async listByTenantEmailIgnoringCase(tenantId: string, email: string) {
    const rows = await this.database
      .prepare(
        "SELECT * FROM users WHERE tenant_id = ? AND lower(email) = lower(?)",
      )
      .bind(tenantId, email)
      .all<Record<string, unknown>>();
    return rows.results.map((row) => this.map(row));
  }
  async findById(id: string) {
    const row = await this.database
      .prepare("SELECT * FROM users WHERE id = ?")
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async save(user: UserRecord) {
    await this.database
      .prepare(
        "INSERT INTO users (id, tenant_id, email, display_name, password_hash, is_super_admin, suspended, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET tenant_id=excluded.tenant_id,email=excluded.email,display_name=excluded.display_name,password_hash=excluded.password_hash,is_super_admin=excluded.is_super_admin,suspended=excluded.suspended",
      )
      .bind(
        user.id,
        user.tenantId,
        user.email,
        user.displayName,
        user.passwordHash,
        user.isSuperAdmin ? 1 : 0,
        user.suspended ? 1 : 0,
        new Date().toISOString(),
      )
      .run();
  }
  async listByTenant(tenantId: string) {
    const rows = await this.database
      .prepare("SELECT * FROM users WHERE tenant_id=? ORDER BY display_name")
      .bind(tenantId)
      .all<Record<string, unknown>>();
    return rows.results.map((row) => this.map(row));
  }
}
