import type { AiUsageRepository } from "../../domain/usecase/adapter-interface/repository/AiUsageRepository";
export class D1AiUsageRepository implements AiUsageRepository {
  constructor(private readonly database: D1Database) {}
  async reserve(input: {
    tenantId: string;
    questionId: string;
    monthIso: string;
    amountUsdMicros: number;
    capUsdMicros: number;
    recordedAt: string;
  }) {
    const result = await this.database
      .prepare(
        "INSERT INTO ai_usage (id,tenant_id,question_id,cost_usd_micros,recorded_at) SELECT ?,?,?,?,? WHERE (SELECT COALESCE(SUM(cost_usd_micros),0) FROM ai_usage WHERE tenant_id=? AND recorded_at LIKE ?) + ? <= ?",
      )
      .bind(
        crypto.randomUUID(),
        input.tenantId,
        input.questionId,
        input.amountUsdMicros,
        input.recordedAt,
        input.tenantId,
        `${input.monthIso.slice(0, 7)}%`,
        input.amountUsdMicros,
        input.capUsdMicros,
      )
      .run();
    return result.meta.changes === 1;
  }
  async settle(input: {
    tenantId: string;
    questionId: string;
    monthIso: string;
    costUsdMicros: number;
  }) {
    await this.database
      .prepare(
        "UPDATE ai_usage SET cost_usd_micros=CASE WHEN rowid=(SELECT MIN(rowid) FROM ai_usage WHERE tenant_id=? AND question_id=? AND recorded_at LIKE ?) THEN ? ELSE 0 END WHERE tenant_id=? AND question_id=? AND recorded_at LIKE ?",
      )
      .bind(
        input.tenantId,
        input.questionId,
        `${input.monthIso.slice(0, 7)}%`,
        input.costUsdMicros,
        input.tenantId,
        input.questionId,
        `${input.monthIso.slice(0, 7)}%`,
      )
      .run();
  }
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
