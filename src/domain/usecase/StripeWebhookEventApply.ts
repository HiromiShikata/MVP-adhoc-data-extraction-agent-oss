import { parseStripeWebhookEvent } from "../billing/StripeWebhookEvent";
import type { PaymentGateway } from "./adapter-interface/payment/PaymentGateway";
import type { StripeEventRepository } from "./adapter-interface/repository/StripeEventRepository";
import type { SubscriptionRepository } from "./adapter-interface/repository/SubscriptionRepository";

export const applyStripeWebhookEvent = async (
  deps: {
    subscriptions: SubscriptionRepository;
    stripeEvents: StripeEventRepository;
    payment: PaymentGateway;
  },
  input: { rawBody: string; signatureHeader: string | null; nowIso: string },
) => {
  const verified = await deps.payment.verifyWebhook({
    rawBody: input.rawBody,
    signatureHeader: input.signatureHeader,
    nowUnixSeconds: Math.floor(Date.parse(input.nowIso) / 1000),
  });
  if (!verified.ok)
    return { ok: false as const, reason: "signature_invalid" as const };
  const event = parseStripeWebhookEvent({
    id: verified.eventId,
    type: verified.type,
    data: { object: verified.object },
  });
  if ("error" in event)
    return { ok: false as const, reason: "malformed" as const };
  if (await deps.stripeEvents.hasApplied(event.eventId))
    return { ok: true as const, outcome: "duplicate" as const };
  if (event.kind === "ignored") {
    await deps.stripeEvents.markApplied(event.eventId, input.nowIso);
    return { ok: true as const, outcome: "ignored" as const };
  }
  if (event.kind === "checkout_completed") {
    const existing = await deps.subscriptions.findByTenantId(event.tenantId);
    if (
      existing?.stripeSubscriptionId &&
      existing.stripeSubscriptionId !== event.stripeSubscriptionId
    ) {
      await deps.payment.cancelSubscription?.({
        stripeSubscriptionId: event.stripeSubscriptionId,
      });
      await deps.stripeEvents.markApplied(event.eventId, input.nowIso);
      return {
        ok: true as const,
        outcome: "duplicate_subscription_cancelled" as const,
      };
    }
    const paidThroughIso =
      await deps.payment.retrieveSubscriptionPaidThroughIso(
        event.stripeSubscriptionId,
      );
    await deps.subscriptions.save({
      tenantId: event.tenantId,
      stripeCustomerId: event.stripeCustomerId,
      stripeSubscriptionId: event.stripeSubscriptionId,
      paidThroughIso,
      cancelAtPeriodEnd: existing?.cancelAtPeriodEnd ?? false,
      paymentFailing: false,
      contractEndedAtIso: existing?.contractEndedAtIso ?? null,
      lastInvoiceEventCreatedIso: existing?.lastInvoiceEventCreatedIso ?? null,
      lastSubscriptionEventCreatedIso:
        existing?.lastSubscriptionEventCreatedIso ?? null,
    });
  } else {
    const existing = await deps.subscriptions.findByStripeSubscriptionId(
      event.stripeSubscriptionId,
    );
    if (!existing)
      return {
        ok: false as const,
        reason: "subscription_not_recorded" as const,
      };
    const isInvoiceEvent =
      event.kind === "invoice_paid" || event.kind === "invoice_payment_failed";
    const lastApplied = isInvoiceEvent
      ? existing.lastInvoiceEventCreatedIso
      : existing.lastSubscriptionEventCreatedIso;
    if (lastApplied !== null && verified.createdIso < lastApplied) {
      await deps.stripeEvents.markApplied(event.eventId, input.nowIso);
      return { ok: true as const, outcome: "stale" as const };
    }
    const streamTimes = isInvoiceEvent
      ? { lastInvoiceEventCreatedIso: verified.createdIso }
      : { lastSubscriptionEventCreatedIso: verified.createdIso };
    const expectedTimes = {
      lastInvoiceEventCreatedIso: existing.lastInvoiceEventCreatedIso,
      lastSubscriptionEventCreatedIso: existing.lastSubscriptionEventCreatedIso,
    };
    if (event.kind === "subscription_deleted") {
      const saved = await deps.subscriptions.saveIfEventTimesUnchanged(
        { ...existing, ...streamTimes },
        expectedTimes,
      );
      if (!saved)
        return { ok: false as const, reason: "concurrent_update" as const };
      await deps.subscriptions.recordContractEndedAt(
        existing.tenantId,
        event.endedAtIso,
      );
    } else {
      const saved = await deps.subscriptions.saveIfEventTimesUnchanged(
        {
          ...existing,
          ...(event.kind === "invoice_paid"
            ? { paidThroughIso: event.paidThroughIso, paymentFailing: false }
            : {}),
          ...(event.kind === "invoice_payment_failed"
            ? { paymentFailing: true }
            : {}),
          ...(event.kind === "subscription_updated"
            ? {
                cancelAtPeriodEnd: event.cancelAtPeriodEnd,
                paidThroughIso: event.paidThroughIso,
              }
            : {}),
          ...streamTimes,
        },
        expectedTimes,
      );
      if (!saved)
        return { ok: false as const, reason: "concurrent_update" as const };
    }
  }
  await deps.stripeEvents.markApplied(event.eventId, input.nowIso);
  return { ok: true as const, outcome: "applied" as const };
};
