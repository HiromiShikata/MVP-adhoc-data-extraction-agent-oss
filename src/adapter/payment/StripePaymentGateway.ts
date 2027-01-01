import type { PaymentGateway } from "../../domain/usecase/adapter-interface/payment/PaymentGateway";

const stripeApiVersion = "2024-06-20";

const hexFromBytes = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");

const hmacSha256Hex = async (secret: string, message: string) => {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hexFromBytes(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)),
  );
};

const constantTimeEqual = (left: string, right: string) => {
  if (left.length !== right.length) return false;
  let result = 0;
  for (let i = 0; i < left.length; i++)
    result |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return result === 0;
};

export class StripePaymentGatewayError extends Error {
  readonly name = "StripePaymentGatewayError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export class StripePaymentGateway implements PaymentGateway {
  constructor(
    private readonly config: {
      apiBaseUrl: string;
      secretKey: string;
      priceId: string;
      taxRateId: string;
      webhookSecret: string;
    },
    private readonly fetcher: typeof fetch,
  ) {}
  private async post(path: string, fields: Record<string, string>) {
    const response = await this.fetcher(`${this.config.apiBaseUrl}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.config.secretKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "Stripe-Version": stripeApiVersion,
      },
      body: new URLSearchParams(fields),
    });
    if (!response.ok)
      throw new StripePaymentGatewayError(
        response.status,
        `Stripe request failed with status ${response.status}`,
      );
    return (await response.json()) as { url?: string };
  }
  private async get(path: string) {
    const response = await this.fetcher(`${this.config.apiBaseUrl}${path}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${this.config.secretKey}`,
        "Stripe-Version": stripeApiVersion,
      },
    });
    if (!response.ok)
      throw new StripePaymentGatewayError(
        response.status,
        `Stripe request failed with status ${response.status}`,
      );
    return (await response.json()) as { current_period_end?: unknown };
  }
  async cancelSubscription(input: { stripeSubscriptionId: string }) {
    const response = await this.fetcher(
      `${this.config.apiBaseUrl}/v1/subscriptions/${encodeURIComponent(input.stripeSubscriptionId)}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${this.config.secretKey}`,
          "Stripe-Version": stripeApiVersion,
        },
      },
    );
    if (!response.ok)
      throw new StripePaymentGatewayError(
        response.status,
        `Stripe request failed with status ${response.status}`,
      );
  }
  // The price that Checkout charges. Its unit_amount is the tax-inclusive
  // amount in JPY, which is a zero-decimal currency.
  async retrievePriceAmountJpyIncludingTax() {
    const response = await this.fetcher(
      `${this.config.apiBaseUrl}/v1/prices/${encodeURIComponent(this.config.priceId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.config.secretKey}`,
          "Stripe-Version": stripeApiVersion,
        },
      },
    );
    if (!response.ok)
      throw new StripePaymentGatewayError(
        response.status,
        `Stripe request failed with status ${response.status}`,
      );
    const price = (await response.json()) as {
      unit_amount?: unknown;
      currency?: unknown;
    };
    if (
      price.currency !== "jpy" ||
      typeof price.unit_amount !== "number" ||
      !Number.isSafeInteger(price.unit_amount) ||
      price.unit_amount <= 0
    )
      throw new StripePaymentGatewayError(
        200,
        "Stripe price is not a positive JPY amount",
      );
    return price.unit_amount;
  }
  async retrieveSubscriptionPaidThroughIso(stripeSubscriptionId: string) {
    const subscription = await this.get(
      `/v1/subscriptions/${encodeURIComponent(stripeSubscriptionId)}`,
    );
    if (
      typeof subscription.current_period_end !== "number" ||
      !Number.isFinite(subscription.current_period_end)
    )
      throw new StripePaymentGatewayError(
        200,
        "Stripe subscription did not include current_period_end",
      );
    return new Date(subscription.current_period_end * 1000).toISOString();
  }
  async createCheckoutUrl(input: {
    tenantId: string;
    customerEmail: string | null;
    stripeCustomerId: string | null;
    successUrl: string;
    cancelUrl: string;
  }) {
    if (!this.config.taxRateId)
      throw new StripePaymentGatewayError(
        500,
        "STRIPE_TAX_RATE_ID is not configured",
      );
    const fields: Record<string, string> = {
      mode: "subscription",
      "payment_method_types[0]": "card",
      "line_items[0][price]": this.config.priceId,
      "line_items[0][quantity]": "1",
      "line_items[0][tax_rates][0]": this.config.taxRateId,
      client_reference_id: input.tenantId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    };
    if (input.stripeCustomerId) fields.customer = input.stripeCustomerId;
    else if (input.customerEmail) fields.customer_email = input.customerEmail;
    const result = await this.post("/v1/checkout/sessions", fields);
    if (!result.url)
      throw new StripePaymentGatewayError(
        200,
        "Stripe response did not include a URL",
      );
    return result.url;
  }
  async createPortalUrl(input: {
    stripeCustomerId: string;
    returnUrl: string;
  }) {
    const result = await this.post("/v1/billing_portal/sessions", {
      customer: input.stripeCustomerId,
      return_url: input.returnUrl,
    });
    if (!result.url)
      throw new StripePaymentGatewayError(
        200,
        "Stripe response did not include a URL",
      );
    return result.url;
  }
  async verifyWebhook(input: {
    rawBody: string;
    signatureHeader: string | null;
    nowUnixSeconds: number;
  }): Promise<
    | {
        ok: true;
        eventId: string;
        type: string;
        object: Record<string, unknown>;
        createdIso: string;
      }
    | {
        ok: false;
        reason:
          | "signature_missing"
          | "signature_mismatch"
          | "timestamp_out_of_tolerance";
      }
  > {
    if (!input.signatureHeader)
      return { ok: false as const, reason: "signature_missing" as const };
    const pairs = input.signatureHeader
      .split(",")
      .map((item) => item.split("=", 2));
    const timestamp = Number(pairs.find(([key]) => key === "t")?.[1]);
    if (
      !Number.isFinite(timestamp) ||
      Math.abs(input.nowUnixSeconds - timestamp) > 300
    )
      return {
        ok: false as const,
        reason: "timestamp_out_of_tolerance" as const,
      };
    const presentedSignatures = pairs
      .filter(([key]) => key === "v1")
      .map(([, value]) => value ?? "");
    const expectedSignature = await hmacSha256Hex(
      this.config.webhookSecret,
      `${timestamp}.${input.rawBody}`,
    );
    if (
      !presentedSignatures.some((signature) =>
        constantTimeEqual(expectedSignature, signature),
      )
    )
      return { ok: false as const, reason: "signature_mismatch" as const };
    try {
      const event = JSON.parse(input.rawBody) as {
        id?: unknown;
        type?: unknown;
        created?: unknown;
        data?: { object?: unknown };
      };
      if (
        typeof event.id !== "string" ||
        typeof event.type !== "string" ||
        typeof event.created !== "number" ||
        !Number.isFinite(event.created) ||
        !event.data ||
        !event.data.object ||
        typeof event.data.object !== "object"
      )
        return { ok: false as const, reason: "signature_mismatch" as const };
      return {
        ok: true as const,
        eventId: event.id,
        type: event.type,
        object: event.data.object as Record<string, unknown>,
        createdIso: new Date(event.created * 1000).toISOString(),
      };
    } catch {
      return { ok: false as const, reason: "signature_mismatch" as const };
    }
  }
}
