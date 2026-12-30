import type { AiCapNoticeRepository } from "../../domain/usecase/adapter-interface/repository/AiCapNoticeRepository";

export class D1AiCapNoticeRepository implements AiCapNoticeRepository {
  constructor(private readonly database: D1Database) {}

  async claim(input: {
    tenantId: string;
    monthIso: string;
    claimedAt: string;
  }) {
    const result = await this.database
      .prepare(
        "INSERT INTO ai_cap_notices (tenant_id,month,claimed_at) VALUES (?,?,?) ON CONFLICT(tenant_id,month) DO NOTHING",
      )
      .bind(input.tenantId, input.monthIso, input.claimedAt)
      .run();
    return result.meta.changes === 1 ? "claimed" : "already_claimed";
  }

  async release(input: { tenantId: string; monthIso: string }) {
    await this.database
      .prepare("DELETE FROM ai_cap_notices WHERE tenant_id=? AND month=?")
      .bind(input.tenantId, input.monthIso)
      .run();
  }
}
