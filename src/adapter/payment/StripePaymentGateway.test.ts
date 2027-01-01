import { describe, expect, it } from "vitest";
import { StripePaymentGateway } from "./StripePaymentGateway";

const response = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const signingHeader = async (
  secret: string,
  timestamp: number,
  body: string,
): Promise<string> => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestamp}.${body}`),
  );
  return `t=${timestamp},v1=${Array.from(new Uint8Array(signature), (value) => value.toString(16).padStart(2, "0")).join("")}`;
};

describe("StripePaymentGateway", () => {
  it("reads the JPY unit amount of the Checkout price with a GET request", async () => {
    const urls: string[] = [];
    const methods: string[] = [];
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async (input, init) => {
        urls.push(String(input));
        methods.push(String(init?.method));
        return response({
          currency: "jpy",
          unit_amount: 33000,
          tax_behavior: "inclusive",
        });
      },
    );

    expect(await gateway.retrievePriceAmountJpyIncludingTax()).toBe(33000);
    expect(urls).toEqual(["https://api.stripe.com/v1/prices/price_123"]);
    expect(methods).toEqual(["GET"]);
  });

  it.each([
    {
      name: "a non-JPY currency",
      body: { currency: "usd", unit_amount: 33000 },
    },
    { name: "a missing amount", body: { currency: "jpy" } },
    { name: "a zero amount", body: { currency: "jpy", unit_amount: 0 } },
    {
      name: "a tax-exclusive price",
      body: { currency: "jpy", unit_amount: 33000, tax_behavior: "exclusive" },
    },
  ])("throws for $name", async ({ body }) => {
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async () => response(body),
    );

    await expect(
      gateway.retrievePriceAmountJpyIncludingTax(),
    ).rejects.toThrow();
  });

  it("sends the pinned API version on every Stripe request", async () => {
    const requests: RequestInit[] = [];
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async (_input, init) => {
        requests.push(init ?? {});
        return response({
          url: "https://stripe.test/session",
          current_period_end: 1769904000,
        });
      },
    );

    await gateway.createCheckoutUrl({
      tenantId: "tenant-1",
      customerEmail: "owner@example.com",
      stripeCustomerId: null,
      successUrl: "https://app.test/success",
      cancelUrl: "https://app.test/cancel",
    });
    await gateway.createPortalUrl({
      stripeCustomerId: "cus-1",
      returnUrl: "https://app.test/billing",
    });
    await gateway.retrieveSubscriptionPaidThroughIso("sub-1");
    await gateway.cancelSubscription({ stripeSubscriptionId: "sub-1" });

    expect(requests).toHaveLength(4);
    for (const request of requests)
      expect(new Headers(request.headers).get("Stripe-Version")).toBe(
        "2024-06-20",
      );
  });

  it("sends subscription checkout form fields to Stripe", async () => {
    const requests: { url: string; init?: RequestInit }[] = [];
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async (input, init) => {
        requests.push({ url: String(input), init });
        return response({ url: "https://checkout.stripe.test/session" });
      },
    );
    const result = await gateway.createCheckoutUrl({
      tenantId: "tenant-1",
      customerEmail: "owner@example.com",
      stripeCustomerId: null,
      successUrl: "https://app.test/success",
      cancelUrl: "https://app.test/cancel",
    });
    expect(result).toBe("https://checkout.stripe.test/session");
    expect(requests[0]?.url).toBe(
      "https://api.stripe.com/v1/checkout/sessions",
    );
    expect(requests[0]?.init?.method).toBe("POST");
    expect(requests[0]?.init?.headers).toMatchObject({
      Authorization: "Bearer sk_test_key",
      "Content-Type": "application/x-www-form-urlencoded",
    });
    const body = new URLSearchParams(String(requests[0]?.init?.body));
    expect(Object.fromEntries(body)).toMatchObject({
      mode: "subscription",
      "payment_method_types[0]": "card",
      "line_items[0][price]": "price_123",
      "line_items[0][quantity]": "1",
      "line_items[0][tax_rates][0]": "txr_test",
      client_reference_id: "tenant-1",
      success_url: "https://app.test/success",
      cancel_url: "https://app.test/cancel",
      customer_email: "owner@example.com",
    });
  });

  it("refuses to start checkout without a configured tax rate and sends no request", async () => {
    const requests: unknown[] = [];
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "",
        webhookSecret: "whsec_secret",
      },
      async (input) => {
        requests.push(input);
        return response({ url: "https://checkout.stripe.test/session" });
      },
    );

    await expect(
      gateway.createCheckoutUrl({
        tenantId: "tenant-1",
        customerEmail: "owner@example.com",
        stripeCustomerId: null,
        successUrl: "https://app.test/success",
        cancelUrl: "https://app.test/cancel",
      }),
    ).rejects.toThrow("STRIPE_TAX_RATE_ID is not configured");
    expect(requests).toEqual([]);
  });

  it("uses an existing Stripe customer when starting checkout", async () => {
    let request: RequestInit | undefined;
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async (_input, init) => {
        request = init;
        return response({ url: "checkout" });
      },
    );
    await gateway.createCheckoutUrl({
      tenantId: "tenant-1",
      customerEmail: null,
      stripeCustomerId: "cus-1",
      successUrl: "success",
      cancelUrl: "cancel",
    });
    expect(new URLSearchParams(String(request?.body)).get("customer")).toBe(
      "cus-1",
    );
    expect(
      new URLSearchParams(String(request?.body)).get("customer_email"),
    ).toBeNull();
  });

  it("sends the customer portal request", async () => {
    const requests: { url: string; init?: RequestInit }[] = [];
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async (input, init) => {
        requests.push({ url: String(input), init });
        return response({ url: "https://billing.stripe.test/portal" });
      },
    );
    expect(
      await gateway.createPortalUrl({
        stripeCustomerId: "cus-1",
        returnUrl: "https://app.test/billing",
      }),
    ).toBe("https://billing.stripe.test/portal");
    expect(requests[0]?.url).toBe(
      "https://api.stripe.com/v1/billing_portal/sessions",
    );
    expect(requests[0]?.init?.method).toBe("POST");
    expect(new URLSearchParams(String(requests[0]?.init?.body))).toEqual(
      new URLSearchParams({
        customer: "cus-1",
        return_url: "https://app.test/billing",
      }),
    );
  });

  it("maps non-2xx Stripe responses to a typed error", async () => {
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async () => response({ error: { message: "declined" } }, 402),
    );
    await expect(
      gateway.createPortalUrl({
        stripeCustomerId: "cus-1",
        returnUrl: "return",
      }),
    ).rejects.toMatchObject({ name: "StripePaymentGatewayError" });
  });

  it("verifies the documented signature cases with a 300-second tolerance", async () => {
    const body = JSON.stringify({
      id: "evt-1",
      type: "invoice.paid",
      created: 1_699_999_000,
      data: { object: {} },
    });
    const now = 1_700_000_000;
    const valid = await signingHeader("whsec_secret", now, body);
    const validSignature = valid.split(",v1=")[1];
    const wrongSignature = "0".repeat(64);
    const expectedValid = {
      ok: true,
      eventId: "evt-1",
      type: "invoice.paid",
      object: {},
      createdIso: "2023-11-14T21:56:40.000Z",
    };
    const cases = [
      {
        name: "valid",
        header: valid,
        body,
        now,
        expected: expectedValid,
      },
      {
        name: "valid signature followed by a rotated-out signature",
        header: `${valid},v1=${wrongSignature}`,
        body,
        now,
        expected: expectedValid,
      },
      {
        name: "rotated-out signature followed by the valid signature",
        header: `t=${now},v1=${wrongSignature},v1=${validSignature}`,
        body,
        now,
        expected: expectedValid,
      },
      {
        name: "only rotated-out signatures",
        header: `t=${now},v1=${wrongSignature},v1=${wrongSignature}`,
        body,
        now,
        expected: { ok: false, reason: "signature_mismatch" },
      },
      {
        name: "wrong secret",
        header: await signingHeader("wrong", now, body),
        body,
        now,
        expected: { ok: false, reason: "signature_mismatch" },
      },
      {
        name: "missing header",
        header: null,
        body,
        now,
        expected: { ok: false, reason: "signature_missing" },
      },
      {
        name: "stale timestamp",
        header: await signingHeader("whsec_secret", now - 301, body),
        body,
        now,
        expected: { ok: false, reason: "timestamp_out_of_tolerance" },
      },
      {
        name: "tampered body",
        header: valid,
        body: `${body}x`,
        now,
        expected: { ok: false, reason: "signature_mismatch" },
      },
    ] as const;
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async () => response({}),
    );
    for (const testCase of cases)
      expect(
        await gateway.verifyWebhook({
          rawBody: testCase.body,
          signatureHeader: testCase.header,
          nowUnixSeconds: testCase.now,
        }),
        testCase.name,
      ).toEqual(testCase.expected);
  });
  it("reads the paid-through time of a subscription from Stripe", async () => {
    const requests: {
      url: string;
      method: string | undefined;
      version: string | undefined;
    }[] = [];
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async (input, init) => {
        requests.push({
          url: String(input),
          method: init?.method,
          version:
            new Headers(init?.headers).get("Stripe-Version") ?? undefined,
        });
        return response({ current_period_end: 1769904000 });
      },
    );
    expect(await gateway.retrieveSubscriptionPaidThroughIso("sub_1")).toBe(
      "2026-02-01T00:00:00.000Z",
    );
    expect(requests).toEqual([
      {
        url: "https://api.stripe.com/v1/subscriptions/sub_1",
        method: "GET",
        version: "2024-06-20",
      },
    ]);
  });

  it("maps a failed subscription lookup to a typed error", async () => {
    const gateway = new StripePaymentGateway(
      {
        apiBaseUrl: "https://api.stripe.com",
        secretKey: "sk_test_key",
        priceId: "price_123",
        taxRateId: "txr_test",
        webhookSecret: "whsec_secret",
      },
      async () => response({}, 404),
    );
    await expect(
      gateway.retrieveSubscriptionPaidThroughIso("sub_missing"),
    ).rejects.toMatchObject({ status: 404 });
  });
});
