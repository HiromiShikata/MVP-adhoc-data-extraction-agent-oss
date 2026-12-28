import type {
  RuleRecord,
  RuleRepository,
} from "../../domain/usecase/adapter-interface/repository/RuleRepository";
export class D1RuleRepository implements RuleRepository {
  constructor(private readonly database: D1Database) {}
  async save(v: RuleRecord) {
    await this.database
      .prepare(
        "INSERT INTO rules (id,tenant_id,title,body,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,updated_at=excluded.updated_at",
      )
      .bind(
        v.id,
        v.tenantId,
        v.description,
        v.description,
        new Date().toISOString(),
      )
      .run();
  }
  async listByTenant(t: string) {
    const r = await this.database
      .prepare("SELECT * FROM rules WHERE tenant_id=? ORDER BY updated_at DESC")
      .bind(t)
      .all<Record<string, unknown>>();
    return r.results.map((x) => ({
      id: String(x.id),
      tenantId: String(x.tenant_id),
      description: String(x.body),
    }));
  }
}
