export type StripeWebhookEvent =
  | {
      eventId: string;
      kind: "checkout_completed";
      tenantId: string;
      stripeCustomerId: string;
      stripeSubscriptionId: string;
    }
  | {
      eventId: string;
      kind: "invoice_paid";
      stripeSubscriptionId: string;
      paidThroughIso: string;
    }
  | {
      eventId: string;
      kind: "invoice_payment_failed";
      stripeSubscriptionId: string;
    }
  | {
      eventId: string;
      kind: "subscription_updated";
      stripeSubscriptionId: string;
      cancelAtPeriodEnd: boolean;
      paidThroughIso: string;
    }
  | {
      eventId: string;
      kind: "subscription_deleted";
      stripeSubscriptionId: string;
      endedAtIso: string;
    }
  | { eventId: string; kind: "ignored"; stripeType: string };

const stringValue = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;
const unixIso = (value: unknown): string | null =>
  typeof value === "number" && Number.isFinite(value)
    ? new Date(value * 1000).toISOString()
    : null;

export const parseStripeWebhookEvent = (envelope: {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}): StripeWebhookEvent | { error: "malformed" } => {
  if (
    !stringValue(envelope.id) ||
    !stringValue(envelope.type) ||
    !envelope.data?.object
  )
    return { error: "malformed" };
  const eventId = envelope.id;
  const object = envelope.data.object;
  if (envelope.type === "checkout.session.completed") {
    const metadata = object.metadata;
    const tenantId =
      stringValue(object.client_reference_id) ??
      (metadata && typeof metadata === "object"
        ? stringValue((metadata as Record<string, unknown>).tenantId)
        : null);
    const customer = stringValue(object.customer);
    const subscription = stringValue(object.subscription);
    return tenantId && customer && subscription
      ? {
          eventId,
          kind: "checkout_completed",
          tenantId,
          stripeCustomerId: customer,
          stripeSubscriptionId: subscription,
        }
      : { error: "malformed" };
  }
  if (envelope.type === "invoice.paid") {
    const subscription = stringValue(object.subscription);
    const lines = object.lines;
    const first =
      lines &&
      typeof lines === "object" &&
      Array.isArray((lines as Record<string, unknown>).data)
        ? (lines as { data: unknown[] }).data[0]
        : null;
    const period =
      first && typeof first === "object"
        ? (first as Record<string, unknown>).period
        : null;
    const end =
      period && typeof period === "object"
        ? unixIso((period as Record<string, unknown>).end)
        : null;
    return subscription && end
      ? {
          eventId,
          kind: "invoice_paid",
          stripeSubscriptionId: subscription,
          paidThroughIso: end,
        }
      : { error: "malformed" };
  }
  if (envelope.type === "invoice.payment_failed") {
    const subscription = stringValue(object.subscription);
    return subscription
      ? {
          eventId,
          kind: "invoice_payment_failed",
          stripeSubscriptionId: subscription,
        }
      : { error: "malformed" };
  }
  if (envelope.type === "customer.subscription.updated") {
    const subscription = stringValue(object.id);
    const end = unixIso(object.current_period_end);
    return subscription &&
      end &&
      typeof object.cancel_at_period_end === "boolean"
      ? {
          eventId,
          kind: "subscription_updated",
          stripeSubscriptionId: subscription,
          cancelAtPeriodEnd: object.cancel_at_period_end,
          paidThroughIso: end,
        }
      : { error: "malformed" };
  }
  if (envelope.type === "customer.subscription.deleted") {
    const subscription = stringValue(object.id);
    const end = unixIso(object.ended_at);
    return subscription && end
      ? {
          eventId,
          kind: "subscription_deleted",
          stripeSubscriptionId: subscription,
          endedAtIso: end,
        }
      : { error: "malformed" };
  }
  return { eventId, kind: "ignored", stripeType: envelope.type };
};
