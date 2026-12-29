import type {
  AuditLogListFilters,
  AuditLogRecord,
  AuditLogRepository,
} from "../../domain/usecase/adapter-interface/repository/AuditLogRepository";

export class D1AuditLogRepository implements AuditLogRepository {
  constructor(private readonly database: D1Database) {}

  async save(value: AuditLogRecord) {
    await this.database
      .prepare(
        "INSERT INTO audit_logs (id,tenant_id,user_id,action,detail,occurred_at) VALUES (?,?,?,?,?,?)",
      )
      .bind(
        value.id ?? crypto.randomUUID(),
        value.tenantId,
        value.userId,
        value.action,
        value.detail,
        value.occurredAt,
      )
      .run();
  }

  async listByTenant(
    tenantId: string,
    filters: AuditLogListFilters = {
      from: null,
      to: null,
      actions: [],
      limit: 50,
      offset: 0,
    },
  ) {
    const conditions = ["tenant_id = ?"];
    const countParameters: unknown[] = [tenantId];
    const recordParameters: unknown[] = [tenantId];
    if (filters.from !== null) {
      conditions.push("occurred_at >= ?");
      countParameters.push(filters.from);
      recordParameters.push(filters.from);
    }
    if (filters.to !== null) {
      conditions.push("occurred_at <= ?");
      countParameters.push(filters.to);
      recordParameters.push(filters.to);
    }
    if (filters.actions.length > 0) {
      conditions.push(
        `action IN (${filters.actions.map(() => "?").join(",")})`,
      );
      countParameters.push(...filters.actions);
      recordParameters.push(...filters.actions);
    }
    const where = conditions.join(" AND ");
    const totalRow = await this.database
      .prepare(`SELECT COUNT(*) AS total FROM audit_logs WHERE ${where}`)
      .bind(...countParameters)
      .first<{ total: number }>();
    const rows = await this.database
      .prepare(
        `SELECT id, tenant_id, user_id, action, detail, occurred_at, (SELECT display_name FROM users WHERE users.id = audit_logs.user_id) AS user_name FROM audit_logs WHERE ${where} ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?`,
      )
      .bind(...recordParameters, filters.limit, filters.offset)
      .all<Record<string, unknown>>();
    return {
      records: rows.results.map((row) => ({
        id: String(row.id),
        tenantId: row.tenant_id === null ? null : String(row.tenant_id),
        userId: row.user_id === null ? null : String(row.user_id),
        action: String(row.action),
        detail: String(row.detail),
        occurredAt: String(row.occurred_at),
        userName: row.user_name === null ? null : String(row.user_name),
      })),
      total: Number(totalRow?.total ?? 0),
    };
  }
}
