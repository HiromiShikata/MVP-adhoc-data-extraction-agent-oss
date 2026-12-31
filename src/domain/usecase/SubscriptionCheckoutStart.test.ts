import { describe, expect, it } from "vitest";
import type { SubscriptionRecord } from "../billing/Subscription";
import type { PaymentGateway } from "./adapter-interface/payment/PaymentGateway";
import type { SubscriptionRepository } from "./adapter-interface/repository/SubscriptionRepository";
import { startSubscriptionCheckout } from "./SubscriptionCheckoutStart";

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
  readonly checkoutInputs: Parameters<
    PaymentGateway["createCheckoutUrl"]
  >[0][] = [];
  async createCheckoutUrl(
    input: Parameters<PaymentGateway["createCheckoutUrl"]>[0],
  ) {
    this.checkoutInputs.push(input);
    return "https://checkout.stripe.test/session";
  }
  async createPortalUrl() {
    return "https://portal.stripe.test/session";
  }
  verifyWebhook() {
    return { ok: false as const, reason: "signature_missing" as const };
  }
}

const subscription = (
  overrides: Partial<SubscriptionRecord> = {},
): SubscriptionRecord => ({
  tenantId: "tenant-1",
  stripeCustomerId: null,
  stripeSubscriptionId: null,
  paidThroughIso: null,
  cancelAtPeriodEnd: false,
  paymentFailing: false,
  contractEndedAtIso: null,
  ...overrides,
});

describe("startSubscriptionCheckout", () => {
  it("creates a checkout session for an unsubscribed tenant", async () => {
    const subscriptions = new InMemorySubscriptionRepository([]);
    const payment = new FakePaymentGateway();
    const result = await startSubscriptionCheckout(
      { subscriptions, payment },
      {
        tenantId: "tenant-1",
        customerEmail: "owner@example.com",
        successUrl: "https://app.test/success",
        cancelUrl: "https://app.test/cancel",
      },
    );
    expect(result).toEqual({
      ok: true,
      checkoutUrl: "https://checkout.stripe.test/session",
    });
    expect(payment.checkoutInputs).toEqual([
      {
        tenantId: "tenant-1",
        customerEmail: "owner@example.com",
        stripeCustomerId: null,
        successUrl: "https://app.test/success",
        cancelUrl: "https://app.test/cancel",
      },
    ]);
  });

  it("rejects an existing Stripe subscription without calling Stripe", async () => {
    const cases = [
      {
        record: subscription({ stripeSubscriptionId: "sub-1" }),
        reason: "already_subscribed",
      },
    ] as const;
    for (const testCase of cases) {
      const payment = new FakePaymentGateway();
      const result = await startSubscriptionCheckout(
        {
          subscriptions: new InMemorySubscriptionRepository([testCase.record]),
          payment,
        },
        {
          tenantId: "tenant-1",
          customerEmail: null,
          successUrl: "success",
          cancelUrl: "cancel",
        },
      );
      expect(result).toEqual({ ok: false, reason: testCase.reason });
      expect(payment.checkoutInputs).toHaveLength(0);
    }
  });
});
