import type { PaymentGateway } from "./adapter-interface/payment/PaymentGateway";
import type { SubscriptionRepository } from "./adapter-interface/repository/SubscriptionRepository";
export const startSubscriptionPortal = async (
  deps: { subscriptions: SubscriptionRepository; payment: PaymentGateway },
  input: { tenantId: string; returnUrl: string },
) => {
  const record = await deps.subscriptions.findByTenantId(input.tenantId);
  if (!record?.stripeCustomerId)
    return { ok: false as const, reason: "no_subscription" as const };
  return {
    ok: true as const,
    portalUrl: await deps.payment.createPortalUrl({
      stripeCustomerId: record.stripeCustomerId,
      returnUrl: input.returnUrl,
    }),
  };
};
