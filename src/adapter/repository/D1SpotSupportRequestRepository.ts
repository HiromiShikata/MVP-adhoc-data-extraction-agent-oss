import type {
  SpotSupportRequestRecord,
  SpotSupportRequestRepository,
} from "../../domain/usecase/adapter-interface/repository/SpotSupportRequestRepository";
export class D1SpotSupportRequestRepository
  implements SpotSupportRequestRepository
{
  constructor(private readonly database: D1Database) {}
  private map(r: Record<string, unknown>): SpotSupportRequestRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      questionId: String(r.question_id),
      reason: String(r.reason),
      status: String(r.status) as "open" | "resolved",
      createdAt: String(r.created_at),
    };
  }
  async save(v: SpotSupportRequestRecord) {
    await this.database
      .prepare(
        "INSERT INTO spot_support_requests (id,tenant_id,question_id,reason,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET reason=excluded.reason,status=excluded.status,updated_at=excluded.updated_at",
      )
      .bind(
        v.id,
        v.tenantId,
        v.questionId,
        v.reason,
        v.status,
        v.createdAt,
        v.createdAt,
      )
      .run();
  }
  async findById(id: string) {
    const r = await this.database
      .prepare("SELECT * FROM spot_support_requests WHERE id=?")
      .bind(id)
      .first<Record<string, unknown>>();
    return r ? this.map(r) : null;
  }
  async listByTenant(t: string) {
    const r = await this.database
      .prepare(
        "SELECT * FROM spot_support_requests WHERE tenant_id=? ORDER BY created_at DESC",
      )
      .bind(t)
      .all<Record<string, unknown>>();
    return r.results.map((x) => this.map(x));
  }
}
