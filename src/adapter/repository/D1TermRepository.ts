import type {
  TermRecord,
  TermRepository,
} from "../../domain/usecase/adapter-interface/repository/TermRepository";
export class D1TermRepository implements TermRepository {
  constructor(private readonly database: D1Database) {}
  async save(v: TermRecord) {
    await this.database
      .prepare(
        "INSERT INTO terms (id,tenant_id,name,definition,status,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(tenant_id,name) DO UPDATE SET definition=excluded.definition,updated_at=excluded.updated_at",
      )
      .bind(
        v.id,
        v.tenantId,
        v.name,
        v.definition,
        "active",
        new Date().toISOString(),
      )
      .run();
  }
  async listByTenant(t: string) {
    const r = await this.database
      .prepare("SELECT * FROM terms WHERE tenant_id=? ORDER BY name")
      .bind(t)
      .all<Record<string, unknown>>();
    return r.results.map((x) => ({
      id: String(x.id),
      tenantId: String(x.tenant_id),
      name: String(x.name),
      definition: String(x.definition),
    }));
  }
}
