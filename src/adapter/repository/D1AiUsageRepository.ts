import type { AiUsageRepository } from "../../domain/usecase/adapter-interface/repository/AiUsageRepository";
export class D1AiUsageRepository implements AiUsageRepository {
  constructor(private readonly database: D1Database) {}
  async record(t: string, q: string, c: number, at: string) {
    await this.database
      .prepare(
        "INSERT INTO ai_usage (id,tenant_id,question_id,cost_usd_micros,recorded_at) VALUES (?,?,?,?,?)",
      )
      .bind(crypto.randomUUID(), t, q, c, at)
      .run();
  }
  async spentUsdMicrosThisMonth(t: string, m: string) {
    const r = await this.database
      .prepare(
        "SELECT COALESCE(SUM(cost_usd_micros),0) AS total FROM ai_usage WHERE tenant_id=? AND recorded_at LIKE ?",
      )
      .bind(t, `${m.slice(0, 7)}%`)
      .first<{ total: number }>();
    return Number(r?.total ?? 0);
  }
}
