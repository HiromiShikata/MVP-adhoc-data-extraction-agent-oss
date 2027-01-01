import { describe, expect, it } from "vitest";
import { parseStripeWebhookEvent } from "./StripeWebhookEvent";

describe("parseStripeWebhookEvent", () => {
  it("maps documented Stripe event objects and rejects missing required fields", () => {
    const cases = [
      {
        name: "checkout completed with client reference",
        envelope: {
          id: "evt-checkout",
          type: "checkout.session.completed",
          data: {
            object: {
              client_reference_id: "tenant-1",
              customer: "cus-1",
              subscription: "sub-1",
            },
          },
        },
        expected: {
          eventId: "evt-checkout",
          kind: "checkout_completed",
          tenantId: "tenant-1",
          stripeCustomerId: "cus-1",
          stripeSubscriptionId: "sub-1",
        },
      },
      {
        name: "checkout completed with tenant metadata",
        envelope: {
          id: "evt-checkout-meta",
          type: "checkout.session.completed",
          data: {
            object: {
              metadata: { tenantId: "tenant-2" },
              customer: "cus-2",
              subscription: "sub-2",
            },
          },
        },
        expected: {
          eventId: "evt-checkout-meta",
          kind: "checkout_completed",
          tenantId: "tenant-2",
          stripeCustomerId: "cus-2",
          stripeSubscriptionId: "sub-2",
        },
      },
      {
        name: "invoice paid",
        envelope: {
          id: "evt-paid",
          type: "invoice.paid",
          data: {
            object: {
              subscription: "sub-1",
              lines: { data: [{ period: { end: 1769904000 } }] },
            },
          },
        },
        expected: {
          eventId: "evt-paid",
          kind: "invoice_paid",
          stripeSubscriptionId: "sub-1",
          paidThroughIso: new Date(1769904000 * 1000).toISOString(),
        },
      },
      {
        name: "invoice payment failed",
        envelope: {
          id: "evt-failed",
          type: "invoice.payment_failed",
          data: { object: { subscription: "sub-1" } },
        },
        expected: {
          eventId: "evt-failed",
          kind: "invoice_payment_failed",
          stripeSubscriptionId: "sub-1",
        },
      },
      {
        name: "subscription updated",
        envelope: {
          id: "evt-updated",
          type: "customer.subscription.updated",
          data: {
            object: {
              id: "sub-1",
              cancel_at_period_end: true,
              current_period_end: 1769904000,
            },
          },
        },
        expected: {
          eventId: "evt-updated",
          kind: "subscription_updated",
          stripeSubscriptionId: "sub-1",
          cancelAtPeriodEnd: true,
          paidThroughIso: new Date(1769904000 * 1000).toISOString(),
        },
      },
      {
        name: "subscription deleted with ended time",
        envelope: {
          id: "evt-deleted",
          type: "customer.subscription.deleted",
          data: {
            object: {
              id: "sub-1",
              ended_at: 1769904000,
              canceled_at: 1769800000,
            },
          },
        },
        expected: {
          eventId: "evt-deleted",
          kind: "subscription_deleted",
          stripeSubscriptionId: "sub-1",
          endedAtIso: new Date(1769904000 * 1000).toISOString(),
        },
      },
      {
        name: "unknown event",
        envelope: {
          id: "evt-unknown",
          type: "charge.succeeded",
          data: { object: {} },
        },
        expected: {
          eventId: "evt-unknown",
          kind: "ignored",
          stripeType: "charge.succeeded",
        },
      },
      {
        name: "checkout missing subscription",
        envelope: {
          id: "evt-bad",
          type: "checkout.session.completed",
          data: {
            object: { client_reference_id: "tenant-1", customer: "cus-1" },
          },
        },
        expected: { error: "malformed" },
      },
      {
        name: "invoice missing period line",
        envelope: {
          id: "evt-bad-2",
          type: "invoice.paid",
          data: { object: { subscription: "sub-1", lines: { data: [] } } },
        },
        expected: { error: "malformed" },
      },
      {
        name: "updated missing current period",
        envelope: {
          id: "evt-bad-3",
          type: "customer.subscription.updated",
          data: { object: { id: "sub-1", cancel_at_period_end: false } },
        },
        expected: { error: "malformed" },
      },
    ] as const;
    for (const testCase of cases) {
      expect(parseStripeWebhookEvent(testCase.envelope), testCase.name).toEqual(
        testCase.expected,
      );
    }
  });
});
