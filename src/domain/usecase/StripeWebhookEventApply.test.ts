import { describe, expect, it } from "vitest";
import type { SubscriptionRecord } from "../billing/Subscription";
import type { PaymentGateway } from "./adapter-interface/payment/PaymentGateway";
import type { StripeEventRepository } from "./adapter-interface/repository/StripeEventRepository";
import type { SubscriptionRepository } from "./adapter-interface/repository/SubscriptionRepository";
import { applyStripeWebhookEvent } from "./StripeWebhookEventApply";

class InMemorySubscriptionRepository implements SubscriptionRepository {
  saveCalls = 0;
  endedCalls = 0;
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
    this.saveCalls += 1;
    const index = this.records.findIndex(
      (item) => item.tenantId === record.tenantId,
    );
    if (index < 0) this.records.push(record);
    else this.records[index] = record;
  }
  saveIfEventTimesUnchanged(
    record: SubscriptionRecord,
    expected: Pick<
      SubscriptionRecord,
      "lastInvoiceEventCreatedIso" | "lastSubscriptionEventCreatedIso"
    >,
  ) {
    const index = this.records.findIndex(
      (item) => item.tenantId === record.tenantId,
    );
    const current = this.records[index];
    if (
      !current ||
      current.lastInvoiceEventCreatedIso !==
        expected.lastInvoiceEventCreatedIso ||
      current.lastSubscriptionEventCreatedIso !==
        expected.lastSubscriptionEventCreatedIso
    )
      return Promise.resolve(false);
    this.saveCalls += 1;
    this.records[index] = record;
    return Promise.resolve(true);
  }
  async recordContractEndedAt(tenantId: string, endedAtIso: string) {
    this.endedCalls += 1;
    const record = this.records.find((item) => item.tenantId === tenantId);
    if (record) record.contractEndedAtIso = endedAtIso;
  }
}

class InMemoryStripeEventRepository implements StripeEventRepository {
  readonly applied = new Map<string, string>();
  async hasApplied(eventId: string) {
    return this.applied.has(eventId);
  }
  async markApplied(eventId: string, appliedAtIso: string) {
    this.applied.set(eventId, appliedAtIso);
  }
}

class FakePaymentGateway implements PaymentGateway {
  readonly cancelledSubscriptionIds: string[] = [];
  constructor(
    private readonly verification: ReturnType<PaymentGateway["verifyWebhook"]>,
  ) {}
  async createCheckoutUrl() {
    return "checkout";
  }
  async createPortalUrl() {
    return "portal";
  }
  async cancelSubscription(input: { stripeSubscriptionId: string }) {
    this.cancelledSubscriptionIds.push(input.stripeSubscriptionId);
  }
  async retrieveSubscriptionPaidThroughIso() {
    return "2026-02-01T00:00:00.000Z";
  }
  verifyWebhook() {
    return this.verification;
  }
}

const record = (
  overrides: Partial<SubscriptionRecord> = {},
): SubscriptionRecord => ({
  tenantId: "tenant-1",
  stripeCustomerId: "cus-old",
  stripeSubscriptionId: "sub-1",
  paidThroughIso: "2026-01-01T00:00:00.000Z",
  cancelAtPeriodEnd: false,
  paymentFailing: true,
  contractEndedAtIso: null,
  lastInvoiceEventCreatedIso: null,
  lastSubscriptionEventCreatedIso: null,
  ...overrides,
});
const verified = (
  eventId: string,
  type: string,
  object: Record<string, unknown>,
  createdIso = "2026-01-01T00:00:00.000Z",
): Awaited<ReturnType<PaymentGateway["verifyWebhook"]>> => ({
  ok: true,
  eventId,
  type,
  object,
  createdIso,
});
const apply = (
  gateway: PaymentGateway,
  subscriptions: InMemorySubscriptionRepository,
  stripeEvents = new InMemoryStripeEventRepository(),
) =>
  applyStripeWebhookEvent(
    { subscriptions, stripeEvents, payment: gateway },
    {
      rawBody: "{}",
      signatureHeader: "sig",
      nowIso: "2026-01-01T00:00:00.000Z",
    },
  );

const invoiceEventFixtures = [
  {
    name: "invoice.paid uses the top-level subscription id",
    eventId: "evt_invoice_paid_20240620",
    type: "invoice.paid",
    object: {
      id: "in_1MtHbELkdIwHu7ixl4OzzPMv",
      object: "invoice",
      currency: "usd",
      customer: "cus_NeZwdNtLEOXuvB",
      lines: {
        object: "list",
        data: [
          {
            id: "il_1MtHbELkdIwHu7ixl4OzzPMv",
            object: "line_item",
            period: { start: 1767225600, end: 1769904000 },
            quantity: 1,
          },
        ],
        has_more: false,
        url: "/v1/invoices/in_1MtHbELkdIwHu7ixl4OzzPMv/lines",
      },
      paid: true,
      status: "paid",
      subscription: "sub-1",
    },
    initial: record({ paymentFailing: true }),
    expected: {
      paymentFailing: false,
      paidThroughIso: "2026-02-01T00:00:00.000Z",
    },
  },
  {
    name: "invoice.payment_failed uses the top-level subscription id",
    eventId: "evt_invoice_payment_failed_20240620",
    type: "invoice.payment_failed",
    object: {
      id: "in_1MtHbELkdIwHu7ixl4OzzPMv",
      object: "invoice",
      currency: "usd",
      customer: "cus_NeZwdNtLEOXuvB",
      lines: {
        object: "list",
        data: [],
        has_more: false,
        url: "/v1/invoices/in_1MtHbELkdIwHu7ixl4OzzPMv/lines",
      },
      paid: false,
      status: "open",
      subscription: "sub-1",
    },
    initial: record({ paymentFailing: false }),
    expected: { paymentFailing: true },
  },
] as const;

describe("applyStripeWebhookEvent", () => {
  it.each(invoiceEventFixtures)(
    "applies the pinned Stripe invoice fixture: $name",
    async ({ eventId, type, object, initial, expected }) => {
      const subscriptions = new InMemorySubscriptionRepository([
        { ...initial },
      ]);
      const stripeEvents = new InMemoryStripeEventRepository();
      const result = await apply(
        new FakePaymentGateway(verified(eventId, type, object)),
        subscriptions,
        stripeEvents,
      );

      expect(result).toEqual({ ok: true, outcome: "applied" });
      expect(subscriptions.records[0]).toMatchObject(expected);
      expect(stripeEvents.applied.has(eventId)).toBe(true);
    },
  );

  it("rejects an invalid signature before parsing or writing", async () => {
    const subscriptions = new InMemorySubscriptionRepository([record()]);
    const stripeEvents = new InMemoryStripeEventRepository();
    const result = await applyStripeWebhookEvent(
      {
        subscriptions,
        stripeEvents,
        payment: new FakePaymentGateway({
          ok: false,
          reason: "signature_mismatch",
        }),
      },
      {
        rawBody: "not-json",
        signatureHeader: "bad",
        nowIso: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(result).toEqual({ ok: false, reason: "signature_invalid" });
    expect(subscriptions.saveCalls).toBe(0);
    expect(stripeEvents.applied).toHaveLength(0);
  });

  it("rejects malformed verified events without writing", async () => {
    const subscriptions = new InMemorySubscriptionRepository([record()]);
    const result = await apply(
      new FakePaymentGateway(
        verified("evt-bad", "invoice.paid", {
          subscription: "sub-1",
          lines: { data: [] },
        }),
      ),
      subscriptions,
    );
    expect(result).toEqual({ ok: false, reason: "malformed" });
    expect(subscriptions.saveCalls).toBe(0);
  });

  it("applies each supported event and marks it exactly once", async () => {
    const cases = [
      {
        name: "checkout completed creates a record",
        eventId: "evt-checkout",
        type: "checkout.session.completed",
        object: {
          client_reference_id: "tenant-1",
          customer: "cus-1",
          subscription: "sub-1",
        },
        initial: [],
        expected: {
          stripeCustomerId: "cus-1",
          stripeSubscriptionId: "sub-1",
          paidThroughIso: "2026-02-01T00:00:00.000Z",
        },
      },
      {
        name: "invoice paid clears failure and updates period",
        eventId: "evt-paid",
        type: "invoice.paid",
        object: {
          subscription: "sub-1",
          lines: { data: [{ period: { end: 1769904000 } }] },
        },
        initial: [record()],
        expected: {
          paymentFailing: false,
          paidThroughIso: new Date(1769904000 * 1000).toISOString(),
        },
      },
      {
        name: "invoice failure sets paymentFailing",
        eventId: "evt-failed",
        type: "invoice.payment_failed",
        object: { subscription: "sub-1" },
        initial: [record({ paymentFailing: false })],
        expected: { paymentFailing: true },
      },
      {
        name: "subscription update records cancellation and period",
        eventId: "evt-updated",
        type: "customer.subscription.updated",
        object: {
          id: "sub-1",
          cancel_at_period_end: true,
          current_period_end: 1769904000,
        },
        initial: [record()],
        expected: {
          cancelAtPeriodEnd: true,
          paidThroughIso: new Date(1769904000 * 1000).toISOString(),
        },
      },
      {
        name: "subscription deletion records contract end",
        eventId: "evt-deleted",
        type: "customer.subscription.deleted",
        object: { id: "sub-1", ended_at: 1769904000 },
        initial: [record()],
        expected: {
          contractEndedAtIso: new Date(1769904000 * 1000).toISOString(),
        },
      },
      {
        name: "unknown events are ignored but marked",
        eventId: "evt-ignored",
        type: "charge.succeeded",
        object: {},
        initial: [record()],
        expected: null,
      },
    ] as const;
    for (const testCase of cases) {
      const subscriptions = new InMemorySubscriptionRepository([
        ...testCase.initial,
      ]);
      const stripeEvents = new InMemoryStripeEventRepository();
      const gateway = new FakePaymentGateway(
        verified(testCase.eventId, testCase.type, testCase.object),
      );
      const result = await applyStripeWebhookEvent(
        { subscriptions, stripeEvents, payment: gateway },
        {
          rawBody: "{}",
          signatureHeader: "sig",
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      );
      expect(result, testCase.name).toEqual({
        ok: true,
        outcome: testCase.expected === null ? "ignored" : "applied",
      });
      expect(stripeEvents.applied.has(testCase.eventId)).toBe(true);
      if (testCase.expected)
        expect(subscriptions.records[0]).toMatchObject(testCase.expected);
    }
  });

  it("cancels a duplicate checkout subscription without replacing the recorded subscription", async () => {
    const subscriptions = new InMemorySubscriptionRepository([record()]);
    const gateway = new FakePaymentGateway(
      verified("evt-duplicate-checkout", "checkout.session.completed", {
        client_reference_id: "tenant-1",
        customer: "cus-new",
        subscription: "sub-new",
      }),
    );

    const result = await apply(gateway, subscriptions);

    expect(result).toEqual({
      ok: true,
      outcome: "duplicate_subscription_cancelled",
    });
    expect(subscriptions.records[0]).toMatchObject({
      stripeSubscriptionId: "sub-1",
      stripeCustomerId: "cus-old",
    });
    expect(gateway.cancelledSubscriptionIds).toEqual(["sub-new"]);
  });

  it("records the duplicate cancellation as applied so a redelivery cancels nothing again", async () => {
    const subscriptions = new InMemorySubscriptionRepository([record()]);
    const stripeEvents = new InMemoryStripeEventRepository();
    const gateway = new FakePaymentGateway(
      verified("evt-duplicate-checkout", "checkout.session.completed", {
        client_reference_id: "tenant-1",
        customer: "cus-new",
        subscription: "sub-new",
      }),
    );

    await apply(gateway, subscriptions, stripeEvents);
    const second = await apply(gateway, subscriptions, stripeEvents);

    expect(stripeEvents.applied.has("evt-duplicate-checkout")).toBe(true);
    expect(second).toEqual({ ok: true, outcome: "duplicate" });
    expect(gateway.cancelledSubscriptionIds).toEqual(["sub-new"]);
  });

  it("reports concurrent_update and leaves the event unapplied when the subscription changed during apply", async () => {
    const subscriptions = new InMemorySubscriptionRepository([
      record({ lastInvoiceEventCreatedIso: "2026-01-01T00:00:00.000Z" }),
    ]);
    subscriptions.saveIfEventTimesUnchanged = () => Promise.resolve(false);
    const stripeEvents = new InMemoryStripeEventRepository();
    const gateway = new FakePaymentGateway(
      verified(
        "evt-payment-failed",
        "invoice.payment_failed",
        { subscription: "sub-1" },
        "2026-01-02T00:00:00.000Z",
      ),
    );

    const result = await apply(gateway, subscriptions, stripeEvents);

    expect(result).toEqual({ ok: false, reason: "concurrent_update" });
    expect(stripeEvents.applied.has("evt-payment-failed")).toBe(false);
  });

  it("continues applying invoices for the earlier subscription after cancelling a duplicate checkout", async () => {
    const subscriptions = new InMemorySubscriptionRepository([record()]);
    const gateway = new FakePaymentGateway(
      verified("evt-duplicate-checkout", "checkout.session.completed", {
        client_reference_id: "tenant-1",
        customer: "cus-new",
        subscription: "sub-new",
      }),
    );

    await apply(gateway, subscriptions);
    const paid = await apply(
      new FakePaymentGateway(
        verified("evt-old-subscription-paid", "invoice.paid", {
          subscription: "sub-1",
          lines: { data: [{ period: { end: 1769904000 } }] },
        }),
      ),
      subscriptions,
    );

    expect(paid).toEqual({ ok: true, outcome: "applied" });
    expect(subscriptions.records[0]).toMatchObject({
      stripeSubscriptionId: "sub-1",
      paymentFailing: false,
      paidThroughIso: new Date(1769904000 * 1000).toISOString(),
    });
  });

  it("returns duplicate and changes state zero times on redelivery", async () => {
    const subscriptions = new InMemorySubscriptionRepository([record()]);
    const stripeEvents = new InMemoryStripeEventRepository();
    const gateway = new FakePaymentGateway(
      verified("evt-paid", "invoice.paid", {
        subscription: "sub-1",
        lines: { data: [{ period: { end: 1769904000 } }] },
      }),
    );
    const first = await apply(gateway, subscriptions, stripeEvents);
    const savesAfterFirst = subscriptions.saveCalls;
    const endedAfterFirst = subscriptions.endedCalls;
    const second = await apply(gateway, subscriptions, stripeEvents);
    expect(first).toEqual({ ok: true, outcome: "applied" });
    expect(second).toEqual({ ok: true, outcome: "duplicate" });
    expect(subscriptions.saveCalls).toBe(savesAfterFirst);
    expect(subscriptions.endedCalls).toBe(endedAfterFirst);
  });
  it("drops a subscription update created before a recorded deletion", async () => {
    const subscriptions = new InMemorySubscriptionRepository([record()]);
    const stripeEvents = new InMemoryStripeEventRepository();
    const deleted = await apply(
      new FakePaymentGateway(
        verified(
          "evt-deleted",
          "customer.subscription.deleted",
          { id: "sub-1", ended_at: 1769904000 },
          "2026-01-20T00:00:00.000Z",
        ),
      ),
      subscriptions,
      stripeEvents,
    );
    const staleUpdate = await apply(
      new FakePaymentGateway(
        verified(
          "evt-stale-update",
          "customer.subscription.updated",
          {
            id: "sub-1",
            cancel_at_period_end: true,
            current_period_end: 1769904000,
          },
          "2026-01-10T00:00:00.000Z",
        ),
      ),
      subscriptions,
      stripeEvents,
    );
    expect(deleted).toEqual({ ok: true, outcome: "applied" });
    expect(staleUpdate).toEqual({ ok: true, outcome: "stale" });
    expect(subscriptions.records[0]).toMatchObject({
      cancelAtPeriodEnd: false,
      lastSubscriptionEventCreatedIso: "2026-01-20T00:00:00.000Z",
    });
  });

  it("asks Stripe to retry a subscription event whose subscription is not recorded yet", async () => {
    const cases = [
      {
        name: "invoice paid",
        type: "invoice.paid",
        object: {
          subscription: "sub-1",
          lines: { data: [{ period: { end: 1769904000 } }] },
        },
      },
      {
        name: "invoice payment failed",
        type: "invoice.payment_failed",
        object: { subscription: "sub-1" },
      },
      {
        name: "subscription updated",
        type: "customer.subscription.updated",
        object: {
          id: "sub-1",
          cancel_at_period_end: false,
          current_period_end: 1769904000,
        },
      },
      {
        name: "subscription deleted",
        type: "customer.subscription.deleted",
        object: { id: "sub-1", ended_at: 1769904000 },
      },
    ] as const;
    for (const testCase of cases) {
      const subscriptions = new InMemorySubscriptionRepository([]);
      const stripeEvents = new InMemoryStripeEventRepository();
      const result = await apply(
        new FakePaymentGateway(
          verified("evt-early", testCase.type, { ...testCase.object }),
        ),
        subscriptions,
        stripeEvents,
      );
      expect(result, testCase.name).toEqual({
        ok: false,
        reason: "subscription_not_recorded",
      });
      expect(stripeEvents.applied.has("evt-early"), testCase.name).toBe(false);
      expect(subscriptions.saveCalls, testCase.name).toBe(0);
      expect(subscriptions.endedCalls, testCase.name).toBe(0);
    }
  });

  it("drops a notification created before the last applied one for the same subscription", async () => {
    const cases = [
      {
        name: "older failure after a newer payment",
        type: "invoice.payment_failed",
        object: { subscription: "sub-1" },
        createdIso: "2026-01-10T00:00:00.000Z",
        initial: record({
          paymentFailing: false,
          lastInvoiceEventCreatedIso: "2026-01-20T00:00:00.000Z",
        }),
        expectedOutcome: "stale",
        expectedState: { paymentFailing: false },
      },
      {
        name: "newer failure after an older payment",
        type: "invoice.payment_failed",
        object: { subscription: "sub-1" },
        createdIso: "2026-01-20T00:00:00.000Z",
        initial: record({
          paymentFailing: false,
          lastInvoiceEventCreatedIso: "2026-01-10T00:00:00.000Z",
        }),
        expectedOutcome: "applied",
        expectedState: {
          paymentFailing: true,
          lastInvoiceEventCreatedIso: "2026-01-20T00:00:00.000Z",
        },
      },
      {
        name: "older payment after a newer failure keeps the failure",
        type: "invoice.paid",
        object: {
          subscription: "sub-1",
          lines: { data: [{ period: { end: 1769904000 } }] },
        },
        createdIso: "2026-01-10T00:00:00.000Z",
        initial: record({
          paymentFailing: true,
          lastInvoiceEventCreatedIso: "2026-01-20T00:00:00.000Z",
        }),
        expectedOutcome: "stale",
        expectedState: { paymentFailing: true },
      },
      {
        name: "a payment after a newer subscription update is not stale",
        type: "invoice.paid",
        object: {
          subscription: "sub-1",
          lines: { data: [{ period: { end: 1769904000 } }] },
        },
        createdIso: "2026-01-10T00:00:00.000Z",
        initial: record({
          paymentFailing: true,
          lastSubscriptionEventCreatedIso: "2026-01-20T00:00:00.000Z",
        }),
        expectedOutcome: "applied",
        expectedState: {
          paymentFailing: false,
          lastInvoiceEventCreatedIso: "2026-01-10T00:00:00.000Z",
        },
      },
      {
        name: "a subscription update after a newer payment is not stale",
        type: "customer.subscription.updated",
        object: {
          id: "sub-1",
          cancel_at_period_end: true,
          current_period_end: 1769904000,
        },
        createdIso: "2026-01-10T00:00:00.000Z",
        initial: record({
          lastInvoiceEventCreatedIso: "2026-01-20T00:00:00.000Z",
        }),
        expectedOutcome: "applied",
        expectedState: {
          cancelAtPeriodEnd: true,
          lastSubscriptionEventCreatedIso: "2026-01-10T00:00:00.000Z",
        },
      },
    ] as const;
    for (const testCase of cases) {
      const subscriptions = new InMemorySubscriptionRepository([
        { ...testCase.initial },
      ]);
      const stripeEvents = new InMemoryStripeEventRepository();
      const result = await apply(
        new FakePaymentGateway(
          verified(
            "evt-order",
            testCase.type,
            { ...testCase.object },
            testCase.createdIso,
          ),
        ),
        subscriptions,
        stripeEvents,
      );
      expect(result, testCase.name).toEqual({
        ok: true,
        outcome: testCase.expectedOutcome,
      });
      expect(stripeEvents.applied.has("evt-order"), testCase.name).toBe(true);
      expect(subscriptions.records[0], testCase.name).toMatchObject(
        testCase.expectedState,
      );
    }
  });
});
