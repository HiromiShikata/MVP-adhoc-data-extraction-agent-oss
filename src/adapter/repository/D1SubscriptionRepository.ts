import type { SubscriptionRecord } from "../../domain/billing/Subscription";
import type { SubscriptionRepository } from "../../domain/usecase/adapter-interface/repository/SubscriptionRepository";
export class D1SubscriptionRepository implements SubscriptionRepository {
  constructor(private readonly database: D1Database) {}
  private map(row: Record<string, unknown>): SubscriptionRecord {
    return {
      tenantId: String(row.tenant_id),
      stripeCustomerId: row.stripe_customer_id as string | null,
      stripeSubscriptionId: row.stripe_subscription_id as string | null,
      paidThroughIso: row.paid_through_at as string | null,
      cancelAtPeriodEnd: Number(row.cancel_at_period_end) === 1,
      paymentFailing: Number(row.payment_failing) === 1,
      contractEndedAtIso: row.contract_ended_at as string | null,
      billingGrandfathered: Number(row.billing_grandfathered) === 1,
      lastInvoiceEventCreatedIso: row.last_invoice_event_at as string | null,
      lastSubscriptionEventCreatedIso: row.last_subscription_event_at as
        | string
        | null,
    };
  }
  async findByTenantId(tenantId: string) {
    const row = await this.database
      .prepare(
        "SELECT t.id AS tenant_id, s.stripe_customer_id, s.stripe_subscription_id, s.paid_through_at, s.cancel_at_period_end, s.payment_failing, s.last_invoice_event_at, s.last_subscription_event_at, t.contract_ended_at, t.billing_grandfathered FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id=t.id WHERE t.id=?",
      )
      .bind(tenantId)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async findByStripeSubscriptionId(id: string) {
    const row = await this.database
      .prepare(
        "SELECT s.*, t.contract_ended_at, t.billing_grandfathered FROM subscriptions s JOIN tenants t ON t.id=s.tenant_id WHERE s.stripe_subscription_id=?",
      )
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async save(record: SubscriptionRecord) {
    await this.database
      .prepare(
        "INSERT INTO subscriptions (tenant_id,stripe_customer_id,stripe_subscription_id,paid_through_at,cancel_at_period_end,payment_failing,last_invoice_event_at,last_subscription_event_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET stripe_customer_id=excluded.stripe_customer_id,stripe_subscription_id=excluded.stripe_subscription_id,paid_through_at=excluded.paid_through_at,cancel_at_period_end=excluded.cancel_at_period_end,payment_failing=excluded.payment_failing,last_invoice_event_at=excluded.last_invoice_event_at,last_subscription_event_at=excluded.last_subscription_event_at,updated_at=excluded.updated_at",
      )
      .bind(
        record.tenantId,
        record.stripeCustomerId,
        record.stripeSubscriptionId,
        record.paidThroughIso,
        record.cancelAtPeriodEnd ? 1 : 0,
        record.paymentFailing ? 1 : 0,
        record.lastInvoiceEventCreatedIso,
        record.lastSubscriptionEventCreatedIso,
        new Date().toISOString(),
      )
      .run();
  }
  async saveIfEventTimesUnchanged(
    record: SubscriptionRecord,
    expected: Pick<
      SubscriptionRecord,
      "lastInvoiceEventCreatedIso" | "lastSubscriptionEventCreatedIso"
    >,
  ) {
    const result = await this.database
      .prepare(
        "UPDATE subscriptions SET stripe_customer_id=?,stripe_subscription_id=?,paid_through_at=?,cancel_at_period_end=?,payment_failing=?,last_invoice_event_at=?,last_subscription_event_at=?,updated_at=? WHERE tenant_id=? AND last_invoice_event_at IS ? AND last_subscription_event_at IS ?",
      )
      .bind(
        record.stripeCustomerId,
        record.stripeSubscriptionId,
        record.paidThroughIso,
        record.cancelAtPeriodEnd ? 1 : 0,
        record.paymentFailing ? 1 : 0,
        record.lastInvoiceEventCreatedIso,
        record.lastSubscriptionEventCreatedIso,
        new Date().toISOString(),
        record.tenantId,
        expected.lastInvoiceEventCreatedIso,
        expected.lastSubscriptionEventCreatedIso,
      )
      .run();
    return result.meta.changes === 1;
  }
  async recordContractEndedAt(tenantId: string, endedAtIso: string) {
    await this.database
      .prepare("UPDATE tenants SET contract_ended_at=? WHERE id=?")
      .bind(endedAtIso, tenantId)
      .run();
  }
}
