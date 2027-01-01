import type { StripeEventRepository } from "../../domain/usecase/adapter-interface/repository/StripeEventRepository";
export class D1StripeEventRepository implements StripeEventRepository {
  constructor(private readonly database: D1Database) {}
  async hasApplied(eventId: string) {
    return Boolean(
      await this.database
        .prepare("SELECT event_id FROM stripe_events WHERE event_id=?")
        .bind(eventId)
        .first(),
    );
  }
  async markApplied(eventId: string, appliedAtIso: string) {
    await this.database
      .prepare("INSERT INTO stripe_events (event_id,applied_at) VALUES (?,?)")
      .bind(eventId, appliedAtIso)
      .run();
  }
}
