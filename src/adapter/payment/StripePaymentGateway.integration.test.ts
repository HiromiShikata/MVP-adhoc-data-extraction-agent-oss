import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  StripePaymentGateway,
  StripePaymentGatewayError,
} from "./StripePaymentGateway";

const stripeMockUrl = process.env.STRIPE_MOCK_URL;
const webhookSecret = "whsec_integration_test_secret";
const nowUnixSeconds = 1767225600;

const gateway = () => {
  if (!stripeMockUrl)
    throw new Error(
      "STRIPE_MOCK_URL is required: start stripemock/stripe-mock and set its URL",
    );
  return new StripePaymentGateway(
    {
      apiBaseUrl: stripeMockUrl,
      secretKey: "stripe-mock-placeholder-key",
      priceId: "price_integration",
      taxRateId: "txr_integration",
      webhookSecret,
    },
    fetch.bind(globalThis),
  );
};

const signed = (rawBody: string, timestamp: number) => {
  const signature = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  return `t=${timestamp},v1=${signature}`;
};

describe("StripePaymentGateway against stripe-mock", () => {
  it("sends a subscription-mode checkout request that stripe-mock accepts", async () => {
    const error = await gateway()
      .createCheckoutUrl({
        tenantId: "tenant-integration",
        customerEmail: "owner@example.invalid",
        stripeCustomerId: null,
        successUrl: "https://app.example.invalid/billing/success",
        cancelUrl: "https://app.example.invalid/billing/cancel",
      })
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(StripePaymentGatewayError);
    expect((error as StripePaymentGatewayError).status).toBe(200);
    expect((error as StripePaymentGatewayError).message).toBe(
      "Stripe response did not include a URL",
    );
  });

  it("creates a customer portal URL for an existing customer", async () => {
    const url = await gateway().createPortalUrl({
      stripeCustomerId: "cus_integration",
      returnUrl: "https://app.example.invalid/billing",
    });

    expect(url).toMatch(/^https:\/\//);
  });

  it("reads the paid-through time of a subscription", async () => {
    const paidThroughIso =
      await gateway().retrieveSubscriptionPaidThroughIso("sub_integration");

    expect(Number.isNaN(Date.parse(paidThroughIso))).toBe(false);
  });

  it("cancels a subscription at the Stripe API", async () => {
    await expect(
      gateway().cancelSubscription({ stripeSubscriptionId: "sub_integration" }),
    ).resolves.toBeUndefined();
  });

  it("accepts a webhook signed with the configured secret and rejects a tampered body", async () => {
    const rawBody = JSON.stringify({
      id: "evt_integration",
      type: "invoice.paid",
      created: nowUnixSeconds,
      data: { object: { subscription: "sub_integration" } },
    });
    const valid = await gateway().verifyWebhook({
      rawBody,
      signatureHeader: signed(rawBody, nowUnixSeconds),
      nowUnixSeconds,
    });
    const tampered = await gateway().verifyWebhook({
      rawBody: rawBody.replace("invoice.paid", "invoice.payment_failed"),
      signatureHeader: signed(rawBody, nowUnixSeconds),
      nowUnixSeconds,
    });

    expect(valid).toMatchObject({
      ok: true,
      eventId: "evt_integration",
      type: "invoice.paid",
    });
    expect(tampered).toEqual({ ok: false, reason: "signature_mismatch" });
  });
});
