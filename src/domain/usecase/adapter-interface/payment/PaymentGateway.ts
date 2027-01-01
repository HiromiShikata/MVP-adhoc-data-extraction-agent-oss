export interface PaymentGateway {
  createCheckoutUrl(input: {
    tenantId: string;
    customerEmail: string | null;
    stripeCustomerId: string | null;
    successUrl: string;
    cancelUrl: string;
  }): Promise<string>;
  retrievePriceAmountJpyIncludingTax(): Promise<number>;
  retrieveSubscriptionPaidThroughIso(
    stripeSubscriptionId: string,
  ): Promise<string>;
  createPortalUrl(input: {
    stripeCustomerId: string;
    returnUrl: string;
  }): Promise<string>;
  cancelSubscription?(input: { stripeSubscriptionId: string }): Promise<void>;
  verifyWebhook(input: {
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
  >;
}
