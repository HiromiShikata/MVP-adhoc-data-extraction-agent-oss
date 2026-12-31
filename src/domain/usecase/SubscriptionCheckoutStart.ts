import type { PaymentGateway } from "./adapter-interface/payment/PaymentGateway";
import type { SubscriptionRepository } from "./adapter-interface/repository/SubscriptionRepository";
export const startSubscriptionCheckout = async (
  deps: { subscriptions: SubscriptionRepository; payment: PaymentGateway },
  input: {
    tenantId: string;
    customerEmail: string | null;
    successUrl: string;
    cancelUrl: string;
  },
) => {
  const record = await deps.subscriptions.findByTenantId(input.tenantId);
  if (record?.stripeSubscriptionId)
    return { ok: false as const, reason: "already_subscribed" as const };
  return {
    ok: true as const,
    checkoutUrl: await deps.payment.createCheckoutUrl({
      ...input,
      stripeCustomerId: record?.stripeCustomerId ?? null,
    }),
  };
};
