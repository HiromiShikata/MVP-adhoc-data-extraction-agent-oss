export type SubscriptionRecord = {
  tenantId: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  paidThroughIso: string | null;
  cancelAtPeriodEnd: boolean;
  paymentFailing: boolean;
  contractEndedAtIso: string | null;
  billingGrandfathered?: boolean;
  lastInvoiceEventCreatedIso: string | null;
  lastSubscriptionEventCreatedIso: string | null;
};

export type TenantUsageOperation = "export" | "billing" | "other";
export type TenantUsageDenial =
  "no_subscription" | "payment_failed" | "period_expired" | "contract_ended";

export const judgeTenantUsageAccess = (input: {
  record: SubscriptionRecord;
  nowIso: string;
  operation: TenantUsageOperation;
}): { allowed: true } | { allowed: false; reason: TenantUsageDenial } => {
  if (input.operation === "billing" || input.operation === "export")
    return { allowed: true };
  if (input.record.billingGrandfathered) return { allowed: true };
  if (input.record.contractEndedAtIso)
    return { allowed: false, reason: "contract_ended" };
  if (input.record.paymentFailing)
    return { allowed: false, reason: "payment_failed" };
  if (!input.record.paidThroughIso)
    return { allowed: false, reason: "no_subscription" };
  if (input.record.paidThroughIso <= input.nowIso)
    return { allowed: false, reason: "period_expired" };
  return { allowed: true };
};
