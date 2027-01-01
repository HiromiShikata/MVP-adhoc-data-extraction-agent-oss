import { describe, expect, it } from "vitest";
import type { SubscriptionRecord } from "../billing/Subscription";
import type { PaymentGateway } from "./adapter-interface/payment/PaymentGateway";
import type { SubscriptionRepository } from "./adapter-interface/repository/SubscriptionRepository";
import { startSubscriptionPortal } from "./SubscriptionPortalStart";

class InMemorySubscriptionRepository implements SubscriptionRepository {
  constructor(public records: SubscriptionRecord[]) {}
  async findByTenantId(tenantId: string) {
    return this.records.find((record) => record.tenantId === tenantId) ?? null;
  }
  async findByStripeSubscriptionId(id: string) {
    return (
      this.records.find((record) => record.stripeSubscriptionId === id) ?? null
    );
  }
  async save(record: SubscriptionRecord) {
    this.records.push(record);
  }
  async recordContractEndedAt(tenantId: string, endedAtIso: string) {
    const record = this.records.find((item) => item.tenantId === tenantId);
    if (record) record.contractEndedAtIso = endedAtIso;
  }
}

class FakePaymentGateway implements PaymentGateway {
  readonly portalInputs: Parameters<PaymentGateway["createPortalUrl"]>[0][] =
    [];
  async createCheckoutUrl() {
    return "checkout";
  }
  async createPortalUrl(
    input: Parameters<PaymentGateway["createPortalUrl"]>[0],
  ) {
    this.portalInputs.push(input);
    return "https://portal.stripe.test/session";
  }
  verifyWebhook() {
    return { ok: false as const, reason: "signature_missing" as const };
  }
}

const subscription: SubscriptionRecord = {
  tenantId: "tenant-1",
  stripeCustomerId: "cus-1",
  stripeSubscriptionId: "sub-1",
  paidThroughIso: "2026-02-01T00:00:00.000Z",
  cancelAtPeriodEnd: false,
  paymentFailing: false,
  contractEndedAtIso: null,
};

describe("startSubscriptionPortal", () => {
  it("creates a portal session for a tenant with a Stripe customer", async () => {
    const payment = new FakePaymentGateway();
    const result = await startSubscriptionPortal(
      {
        subscriptions: new InMemorySubscriptionRepository([subscription]),
        payment,
      },
      { tenantId: "tenant-1", returnUrl: "https://app.test/billing" },
    );
    expect(result).toEqual({
      ok: true,
      portalUrl: "https://portal.stripe.test/session",
    });
    expect(payment.portalInputs).toEqual([
      { stripeCustomerId: "cus-1", returnUrl: "https://app.test/billing" },
    ]);
  });

  it("returns no_subscription for missing or customerless records", async () => {
    for (const records of [[], [{ ...subscription, stripeCustomerId: null }]]) {
      const payment = new FakePaymentGateway();
      const result = await startSubscriptionPortal(
        { subscriptions: new InMemorySubscriptionRepository(records), payment },
        { tenantId: "tenant-1", returnUrl: "return" },
      );
      expect(result).toEqual({ ok: false, reason: "no_subscription" });
      expect(payment.portalInputs).toHaveLength(0);
    }
  });
});
