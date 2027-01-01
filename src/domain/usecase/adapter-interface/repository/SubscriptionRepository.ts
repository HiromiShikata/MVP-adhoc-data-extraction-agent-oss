import type { SubscriptionRecord } from "../../../billing/Subscription";
export interface SubscriptionRepository {
  findByTenantId(tenantId: string): Promise<SubscriptionRecord | null>;
  findByStripeSubscriptionId(
    stripeSubscriptionId: string,
  ): Promise<SubscriptionRecord | null>;
  save(record: SubscriptionRecord): Promise<void>;
  saveIfEventTimesUnchanged(
    record: SubscriptionRecord,
    expected: Pick<
      SubscriptionRecord,
      "lastInvoiceEventCreatedIso" | "lastSubscriptionEventCreatedIso"
    >,
  ): Promise<boolean>;
  recordContractEndedAt(tenantId: string, endedAtIso: string): Promise<void>;
}
