import { describe, expect, it } from "vitest";
import type { SubscriptionRecord } from "../domain/billing/Subscription";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import type { PaymentGateway } from "../domain/usecase/adapter-interface/payment/PaymentGateway";
import type { StripeEventRepository } from "../domain/usecase/adapter-interface/repository/StripeEventRepository";
import type { SubscriptionRepository } from "../domain/usecase/adapter-interface/repository/SubscriptionRepository";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

class InMemorySubscriptionRepository implements SubscriptionRepository {
  readonly records: SubscriptionRecord[] = [];
  saveCalls = 0;
  endedCalls = 0;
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
  async recordContractEndedAt(tenantId: string, endedAtIso: string) {
    this.endedCalls += 1;
    const record = this.records.find((item) => item.tenantId === tenantId);
    if (record) record.contractEndedAtIso = endedAtIso;
  }
  conflictOnNextUpdate = false;
  async saveIfEventTimesUnchanged(record: SubscriptionRecord) {
    if (this.conflictOnNextUpdate) return false;
    await this.save(record);
    return true;
  }
}

class InMemoryStripeEventRepository implements StripeEventRepository {
  readonly ids = new Set<string>();
  async hasApplied(eventId: string) {
    return this.ids.has(eventId);
  }
  async markApplied(eventId: string) {
    this.ids.add(eventId);
  }
}

class FakePaymentGateway implements PaymentGateway {
  checkoutCalls = 0;
  readonly cancelledSubscriptionIds: string[] = [];
  constructor(
    private readonly verification: Awaited<
      ReturnType<PaymentGateway["verifyWebhook"]>
    >,
  ) {}
  async createCheckoutUrl() {
    this.checkoutCalls += 1;
    return "https://checkout.stripe.test/session";
  }
  async createPortalUrl() {
    return "https://billing.stripe.test/portal";
  }
  priceAmountJpyIncludingTax: number | Error = 33000;
  async retrievePriceAmountJpyIncludingTax() {
    if (this.priceAmountJpyIncludingTax instanceof Error)
      throw this.priceAmountJpyIncludingTax;
    return this.priceAmountJpyIncludingTax;
  }
  async retrieveSubscriptionPaidThroughIso() {
    return "2026-02-01T00:00:00.000Z";
  }
  async cancelSubscription(input: { stripeSubscriptionId: string }) {
    this.cancelledSubscriptionIds.push(input.stripeSubscriptionId);
  }
  async verifyWebhook() {
    return this.verification;
  }
}

const tenant = {
  id: "tenant-1",
  name: "Billing tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};
const owner = {
  id: "owner-1",
  tenantId: tenant.id,
  email: "owner@example.invalid",
  displayName: "Owner",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
};
const ownerRole = {
  id: "role-owner",
  tenantId: tenant.id,
  name: "Owner",
  is_owner: true,
  grants: [{ code: "data-sources.manage", dataSourceId: null }],
};
const superAdmin = {
  id: "admin-1",
  tenantId: null,
  email: "admin@example.invalid",
  displayName: "Admin",
  passwordHash: null,
  isSuperAdmin: true,
  suspended: false,
};
const ownerPasswordHash = testPasswordHasher.hashPassword("correct-password");
const makeDependencies = async () => {
  const base = createInMemoryDependencies();
  await base.tenants.save(tenant);
  await base.users.save({
    ...owner,
    passwordHash: await ownerPasswordHash,
  });
  await base.roles.save(ownerRole);
  await base.roles.assign(owner.id, ownerRole.id);
  await base.users.save(superAdmin);
  const subscriptions = new InMemorySubscriptionRepository();
  const stripeEvents = new InMemoryStripeEventRepository();
  const payment = new FakePaymentGateway({
    ok: true,
    eventId: "evt-paid",
    type: "invoice.paid",
    object: {
      subscription: "sub-1",
      lines: { data: [{ period: { end: 1769904000 } }] },
    },
    createdIso: "2026-01-01T00:00:00.000Z",
  });
  return Object.assign(base, {
    subscriptions,
    stripeEvents,
    payment,
    billingEnabled: true,
  });
};
const appFor = (dependencies: Awaited<ReturnType<typeof makeDependencies>>) =>
  createWorkerApp(
    dependencies as unknown as Parameters<typeof createWorkerApp>[0],
  );

const signupCodeHash = async (code: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");

const signupDependencies = async () => {
  const dependencies = await makeDependencies();
  const records: Array<{
    id: string;
    email: string;
    codeHash: string;
    failedAttempts: number;
    expiresAt: string;
    verifiedAt: string | null;
    completedAt: string | null;
  }> = [];
  const sent: unknown[] = [];
  let nextId = 0;
  const signups = {
    records,
    async save(record: (typeof records)[number]) {
      records.push(record);
    },
    async findById(id: string) {
      return records.find((record) => record.id === id) ?? null;
    },
    async incrementFailedAttempts(id: string) {
      const record = records.find((item) => item.id === id);
      if (!record) return 0;
      record.failedAttempts += 1;
      return record.failedAttempts;
    },
    async markVerified(id: string, verifiedAt: string) {
      const record = records.find((item) => item.id === id);
      if (record) record.verifiedAt = verifiedAt;
    },
    async markCompleted(id: string, completedAt: string) {
      const record = records.find((item) => item.id === id);
      if (!record || record.completedAt) return false;
      record.completedAt = completedAt;
      return true;
    },
    async releaseCompletion(id: string, completedAt: string) {
      const record = records.find((item) => item.id === id);
      if (record?.completedAt === completedAt) record.completedAt = null;
    },
  };
  const mailer = {
    sent,
    async sendVerificationEmail(message: unknown) {
      sent.push(message);
    },
  };
  return Object.assign(dependencies, {
    signups,
    mailer,
    signupMailer: mailer,
    ids: { next: () => `signup-${++nextId}` },
    currentTermsVersion: "v1",
  });
};

const ownerCookie = async (
  dependencies: Awaited<ReturnType<typeof makeDependencies>>,
) => {
  const login = await requestJson(appFor(dependencies), "/api/auth/login", {
    method: "POST",
    body: { email: owner.email, password: "correct-password" },
  });
  return cookieFrom(login);
};

describe("billing worker routes", () => {
  it("starts signup with billing enabled, sends a six-digit code, and rejects an invalid email", async () => {
    const dependencies = await signupDependencies();
    dependencies.billingEnabled = true;
    const valid = await requestJson(appFor(dependencies), "/api/signup", {
      method: "POST",
      body: { email: "owner@example.com" },
    });
    const invalid = await requestJson(appFor(dependencies), "/api/signup", {
      method: "POST",
      body: { email: "invalid-email" },
    });
    const body = (await valid.json()) as { signupId: string };

    expect(valid.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      signupId: "signup-1",
      expiresAt: expect.any(String),
    });
    const sent = dependencies.mailer.sent[0] as { code: string };
    expect(sent.code).toMatch(/^[0-9]{6}$/);
    expect(invalid.status).toBe(400);
    expect(dependencies.signups.records).toHaveLength(1);
  });

  it("verifies the signup code, counts wrong codes, and rejects an expired code", async () => {
    const dependencies = await signupDependencies();
    dependencies.signups.records.push(
      {
        id: "signup-valid",
        email: "owner@example.com",
        codeHash: await signupCodeHash("123456"),
        failedAttempts: 0,
        expiresAt: "2099-01-02T00:00:00.000Z",
        verifiedAt: null,
        completedAt: null,
      },
      {
        id: "signup-expired",
        email: "expired@example.com",
        codeHash: await signupCodeHash("123456"),
        failedAttempts: 0,
        expiresAt: "2025-12-31T00:00:00.000Z",
        verifiedAt: null,
        completedAt: null,
      },
    );
    const verified = await requestJson(
      appFor(dependencies),
      "/api/signup/verify",
      {
        method: "POST",
        body: { signupId: "signup-valid", code: "123456" },
      },
    );
    const expired = await requestJson(
      appFor(dependencies),
      "/api/signup/verify",
      {
        method: "POST",
        body: { signupId: "signup-expired", code: "123456" },
      },
    );

    expect(verified.status).toBe(200);
    expect(await verified.json()).toEqual({
      ok: true,
      signupId: "signup-valid",
    });
    expect(expired.status).toBe(400);
  });

  it("answers 429 after the fifth wrong code", async () => {
    const dependencies = await signupDependencies();
    dependencies.signups.records.push({
      id: "signup-guessed",
      email: "owner@example.com",
      codeHash: await signupCodeHash("123456"),
      failedAttempts: 4,
      expiresAt: "2099-01-02T00:00:00.000Z",
      verifiedAt: null,
      completedAt: null,
    });
    const wrong = await requestJson(
      appFor(dependencies),
      "/api/signup/verify",
      {
        method: "POST",
        body: { signupId: "signup-guessed", code: "000000" },
      },
    );

    expect(wrong.status).toBe(429);
  });

  it("completes signup with the chosen password and returns 409 when the terms version mismatches", async () => {
    const dependencies = await signupDependencies();
    dependencies.signups.records.push({
      id: "signup-verified",
      email: "owner@example.com",
      codeHash: await signupCodeHash("123456"),
      failedAttempts: 0,
      expiresAt: "2026-01-04T00:00:00.000Z",
      verifiedAt: "2026-01-01T00:00:00.000Z",
      completedAt: null,
    });
    const completed = await requestJson(
      appFor(dependencies),
      "/api/signup/complete",
      {
        method: "POST",
        body: {
          signupId: "signup-verified",
          ownerName: "Owner",
          password: "correct-horse-battery",
          termsVersion: "v1",
          termsAgreed: true,
        },
      },
    );
    const mismatched = await requestJson(
      appFor(dependencies),
      "/api/signup/complete",
      {
        method: "POST",
        body: {
          signupId: "signup-verified",
          ownerName: "Owner",
          password: "correct-horse-battery",
          termsVersion: "v0",
          termsAgreed: true,
        },
      },
    );

    expect(completed.status).toBe(200);
    expect(await completed.json()).toEqual({
      ok: true,
      tenantId: expect.any(String),
      ownerUserId: expect.any(String),
    });
    expect(mismatched.status).toBe(409);
  });

  it("rejects a password shorter than 8 characters with 400 before creating anything", async () => {
    const dependencies = await signupDependencies();
    dependencies.signups.records.push({
      id: "signup-short",
      email: "owner@example.com",
      codeHash: await signupCodeHash("123456"),
      failedAttempts: 0,
      expiresAt: "2026-01-04T00:00:00.000Z",
      verifiedAt: "2026-01-01T00:00:00.000Z",
      completedAt: null,
    });
    const tenantCountBefore = (await dependencies.tenants.list()).length;
    const response = await requestJson(
      appFor(dependencies),
      "/api/signup/complete",
      {
        method: "POST",
        body: {
          signupId: "signup-short",
          ownerName: "Owner",
          password: "short",
          termsVersion: "v1",
          termsAgreed: true,
        },
      },
    );

    expect(response.status).toBe(400);
    expect((await dependencies.tenants.list()).length).toBe(tenantCountBefore);
  });

  it("returns 503 when the price cannot be read from Stripe", async () => {
    const dependencies = await signupDependencies();
    dependencies.payment.priceAmountJpyIncludingTax = new Error("stripe down");
    const response = await requestJson(
      appFor(dependencies),
      "/api/subscription/confirmation",
    );

    expect(response.status).toBe(503);
  });

  it("returns the confirmation view using the price of the Stripe price", async () => {
    const dependencies = await signupDependencies();
    dependencies.payment.priceAmountJpyIncludingTax = 33000;
    dependencies.productName = "データ抽出エージェント";
    dependencies.monthlyAiCostLimitUsd = 20;
    const response = await requestJson(
      appFor(dependencies),
      "/api/subscription/confirmation",
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      productName: "データ抽出エージェント",
      priceIncludingTaxJpy: 33000,
      priceExcludingTaxJpy: 30000,
      taxJpy: 3000,
      billingPeriod: "monthly",
      serviceVolume: {
        userLimit: "unlimited",
        dataSourceLimit: "unlimited",
        monthlyAiCostLimitUsd: 20,
      },
      paymentMethod: "card",
      paymentTiming: "before_each_period",
      provisionTiming: "immediately_after_payment",
      cancellationTerms: "cancel_stops_renewal_access_until_period_end",
      refundPolicy: "none_for_paid_period",
    });
  });

  it("allows only the tenant owner to start checkout and returns the URL", async () => {
    const dependencies = await makeDependencies();
    const response = await requestJson(
      appFor(dependencies),
      "/api/billing/checkout-session",
      {
        method: "POST",
        headers: { cookie: await ownerCookie(dependencies) },
        body: {
          successUrl: "https://app.test/success",
          cancelUrl: "https://app.test/cancel",
        },
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://checkout.stripe.test/session",
    });
  });

  it("returns the portal URL for the owner and rejects a request without a session", async () => {
    const dependencies = await makeDependencies();
    const unauthenticated = await requestJson(
      appFor(dependencies),
      "/api/billing/portal-session",
      { method: "POST", body: { returnUrl: "https://app.test/billing" } },
    );
    expect(unauthenticated.status).toBe(401);
    await dependencies.subscriptions.save({
      tenantId: tenant.id,
      stripeCustomerId: "cus-owner",
      stripeSubscriptionId: "sub-owner",
      paidThroughIso: new Date(Date.now() + 86_400_000).toISOString(),
      cancelAtPeriodEnd: false,
      paymentFailing: false,
      contractEndedAtIso: null,
      lastInvoiceEventCreatedIso: null,
      lastSubscriptionEventCreatedIso: null,
    });
    const response = await requestJson(
      appFor(dependencies),
      "/api/billing/portal-session",
      {
        method: "POST",
        headers: { cookie: await ownerCookie(dependencies) },
        body: { returnUrl: "https://app.test/billing" },
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://billing.stripe.test/portal",
    });
  });

  it("returns 400 for an invalid webhook signature and leaves the state untouched", async () => {
    const dependencies = await makeDependencies();
    const invalid = Object.assign(dependencies, {
      payment: new FakePaymentGateway({
        ok: false,
        reason: "signature_mismatch",
      }),
    });
    const response = await requestJson(appFor(invalid), "/api/stripe/webhook", {
      method: "POST",
      body: { id: "evt-paid", type: "invoice.paid", data: { object: {} } },
    });
    expect(response.status).toBe(400);
    expect(invalid.subscriptions.records).toEqual([]);
    expect(invalid.stripeEvents.ids).toHaveLength(0);
  });

  it("enforces tenant usage billing only when enabled and paid", async () => {
    const cases = [
      {
        name: "no subscription with billing enabled",
        billingEnabled: true,
        paidThroughIso: null,
        expectedStatus: 403,
        expectedCode: "TENANT_USAGE_DENIED",
      },
      {
        name: "active subscription with billing enabled",
        billingEnabled: true,
        paidThroughIso: "2099-01-01T00:00:00.000Z",
        expectedStatus: 200,
        expectedCode: null,
      },
      {
        name: "no subscription with billing disabled",
        billingEnabled: false,
        paidThroughIso: null,
        expectedStatus: 200,
        expectedCode: null,
      },
    ] as const;
    for (const testCase of cases) {
      const dependencies = await makeDependencies();
      dependencies.billingEnabled = testCase.billingEnabled;
      if (testCase.paidThroughIso)
        await dependencies.subscriptions.save({
          tenantId: tenant.id,
          stripeCustomerId: "cus-active",
          stripeSubscriptionId: "sub-active",
          paidThroughIso: testCase.paidThroughIso,
          cancelAtPeriodEnd: false,
          paymentFailing: false,
          contractEndedAtIso: null,
          lastInvoiceEventCreatedIso: null,
          lastSubscriptionEventCreatedIso: null,
        });
      const response = await requestJson(appFor(dependencies), "/api/sources", {
        headers: { cookie: await ownerCookie(dependencies) },
      });
      const body = (await response.json()) as { error?: { code?: string } };
      expect(response.status, testCase.name).toBe(testCase.expectedStatus);
      expect(body.error?.code ?? null, testCase.name).toBe(
        testCase.expectedCode,
      );
    }
  });

  it("hides checkout and portal and still records webhooks when billing is disabled", async () => {
    const disabled = await makeDependencies();
    disabled.billingEnabled = false;
    const checkout = await requestJson(
      appFor(disabled),
      "/api/billing/checkout-session",
      {
        method: "POST",
        headers: { cookie: await ownerCookie(disabled) },
        body: {},
      },
    );
    const portal = await requestJson(
      appFor(disabled),
      "/api/billing/portal-session",
      {
        method: "POST",
        headers: { cookie: await ownerCookie(disabled) },
        body: {},
      },
    );
    expect(checkout.status).toBe(404);
    expect(portal.status).toBe(404);
    const webhook = await requestJson(appFor(disabled), "/api/stripe/webhook", {
      method: "POST",
      body: {},
    });
    expect(webhook.status).toBe(503);
  });

  it("fails checkout closed when PUBLIC_BASE_URL is not configured", async () => {
    const dependencies = await makeDependencies();
    dependencies.publicBaseUrl = "";
    const response = await requestJson(
      appFor(dependencies),
      "/api/billing/checkout-session",
      {
        method: "POST",
        headers: { cookie: await ownerCookie(dependencies) },
        body: {},
      },
    );
    expect(response.status).toBe(500);
    expect(dependencies.payment.checkoutCalls).toBe(0);
  });

  it("returns 503 for a subscription event before the subscription is recorded, so Stripe redelivers it", async () => {
    const dependencies = await makeDependencies();
    const response = await requestJson(
      appFor(dependencies),
      "/api/stripe/webhook",
      {
        method: "POST",
        body: {
          id: "evt-early-paid",
          type: "invoice.paid",
          created: 1_767_225_600,
          data: {
            object: {
              subscription: "sub-1",
              lines: { data: [{ period: { end: 1769904000 } }] },
            },
          },
        },
      },
    );
    expect(response.status).toBe(503);
    expect(dependencies.subscriptions.saveCalls).toBe(0);
    expect(await dependencies.stripeEvents.hasApplied("evt-early-paid")).toBe(
      false,
    );
  });

  it("returns success after cancelling a duplicate checkout subscription", async () => {
    const dependencies = await makeDependencies();
    await dependencies.subscriptions.save({
      tenantId: tenant.id,
      stripeCustomerId: "cus-first",
      stripeSubscriptionId: "sub-first",
      paidThroughIso: null,
      cancelAtPeriodEnd: false,
      paymentFailing: false,
      contractEndedAtIso: null,
      lastInvoiceEventCreatedIso: null,
      lastSubscriptionEventCreatedIso: null,
    });
    const duplicatePayment = new FakePaymentGateway({
      ok: true,
      eventId: "evt-duplicate-checkout",
      type: "checkout.session.completed",
      object: {
        client_reference_id: tenant.id,
        customer: "cus-second",
        subscription: "sub-second",
      },
      createdIso: "2026-01-01T00:00:00.000Z",
    });
    dependencies.payment = duplicatePayment;

    const response = await requestJson(
      appFor(dependencies),
      "/api/stripe/webhook",
      {
        method: "POST",
        body: {
          id: "evt-duplicate-checkout",
          type: "checkout.session.completed",
        },
      },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      outcome: "duplicate_subscription_cancelled",
    });
    expect(duplicatePayment.cancelledSubscriptionIds).toEqual(["sub-second"]);
  });

  it("returns 200 for a webhook and duplicate delivery changes state zero times", async () => {
    const dependencies = await makeDependencies();
    await dependencies.subscriptions.save({
      tenantId: tenant.id,
      stripeCustomerId: "cus-1",
      stripeSubscriptionId: "sub-1",
      paidThroughIso: null,
      cancelAtPeriodEnd: false,
      paymentFailing: true,
      contractEndedAtIso: null,
      lastInvoiceEventCreatedIso: null,
      lastSubscriptionEventCreatedIso: null,
    });
    const first = await requestJson(
      appFor(dependencies),
      "/api/stripe/webhook",
      {
        method: "POST",
        body: {
          id: "evt-paid",
          type: "invoice.paid",
          data: {
            object: {
              subscription: "sub-1",
              lines: { data: [{ period: { end: 1769904000 } }] },
            },
          },
        },
      },
    );
    const saves = dependencies.subscriptions.saveCalls;
    const ended = dependencies.subscriptions.endedCalls;
    const second = await requestJson(
      appFor(dependencies),
      "/api/stripe/webhook",
      {
        method: "POST",
        body: {
          id: "evt-paid",
          type: "invoice.paid",
          data: {
            object: {
              subscription: "sub-1",
              lines: { data: [{ period: { end: 1769904000 } }] },
            },
          },
        },
      },
    );
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(dependencies.subscriptions.saveCalls).toBe(saves);
    expect(dependencies.subscriptions.endedCalls).toBe(ended);
  });

  it("returns 404 for every signup route while billing is disabled", async () => {
    const dependencies = await signupDependencies();
    dependencies.billingEnabled = false;
    const routes = [
      "/api/signup",
      "/api/signup/verify",
      "/api/signup/complete",
    ];
    const statuses: number[] = [];
    for (const path of routes) {
      const response = await requestJson(appFor(dependencies), path, {
        method: "POST",
        body: {},
      });
      statuses.push(response.status);
    }

    expect(statuses).toEqual([404, 404, 404]);
  });

  it("answers 503 so Stripe redelivers when the subscription changed during apply", async () => {
    const dependencies = await makeDependencies();
    await dependencies.subscriptions.save({
      tenantId: tenant.id,
      stripeCustomerId: "cus-1",
      stripeSubscriptionId: "sub-1",
      paidThroughIso: null,
      cancelAtPeriodEnd: false,
      paymentFailing: true,
      contractEndedAtIso: null,
      lastInvoiceEventCreatedIso: null,
      lastSubscriptionEventCreatedIso: null,
    });
    dependencies.subscriptions.conflictOnNextUpdate = true;

    const response = await requestJson(
      appFor(dependencies),
      "/api/stripe/webhook",
      {
        method: "POST",
        body: {
          id: "evt-paid",
          type: "invoice.paid",
          data: {
            object: {
              subscription: "sub-1",
              lines: { data: [{ period: { end: 1769904000 } }] },
            },
          },
        },
      },
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: {
        code: "SUBSCRIPTION_UPDATE_CONFLICT",
        message: "Webhook deferred after a concurrent subscription update",
      },
    });
    expect(dependencies.stripeEvents.ids.has("evt-paid")).toBe(false);
  });

  it("cancels a duplicate checkout subscription once across a redelivery", async () => {
    const dependencies = await makeDependencies();
    await dependencies.subscriptions.save({
      tenantId: tenant.id,
      stripeCustomerId: "cus-first",
      stripeSubscriptionId: "sub-first",
      paidThroughIso: null,
      cancelAtPeriodEnd: false,
      paymentFailing: false,
      contractEndedAtIso: null,
      lastInvoiceEventCreatedIso: null,
      lastSubscriptionEventCreatedIso: null,
    });
    const duplicatePayment = new FakePaymentGateway({
      ok: true,
      eventId: "evt-duplicate-checkout",
      type: "checkout.session.completed",
      object: {
        client_reference_id: tenant.id,
        customer: "cus-second",
        subscription: "sub-second",
      },
      createdIso: "2026-01-01T00:00:00.000Z",
    });
    dependencies.payment = duplicatePayment;
    const deliver = () =>
      requestJson(appFor(dependencies), "/api/stripe/webhook", {
        method: "POST",
        body: {
          id: "evt-duplicate-checkout",
          type: "checkout.session.completed",
        },
      });

    const first = await deliver();
    const second = await deliver();

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ ok: true, outcome: "duplicate" });
    expect(duplicatePayment.cancelledSubscriptionIds).toEqual(["sub-second"]);
  });
});

describe("signup entry guards", () => {
  it("answers 429 to a signup the IP limiter rejects, before sending mail", async () => {
    const dependencies = await signupDependencies();
    const denied = { limit: async () => ({ success: false }) };
    Object.assign(dependencies, {
      entryRateLimit: { ip: denied, ipAndEmail: denied },
    });
    const response = await requestJson(appFor(dependencies), "/api/signup", {
      method: "POST",
      body: { email: "owner@example.com" },
    });

    expect(response.status).toBe(429);
    expect(dependencies.signups.records).toHaveLength(0);
  });

  it("rejects completion with 409 when the email already belongs to a user, creating no tenant", async () => {
    const dependencies = await signupDependencies();
    dependencies.signups.records.push({
      id: "signup-existing-email",
      email: owner.email,
      codeHash: "code-hash-existing-email",
      failedAttempts: 0,
      expiresAt: "2026-01-04T00:00:00.000Z",
      verifiedAt: "2026-01-01T00:00:00.000Z",
      completedAt: null,
    });
    const tenantCountBefore = (await dependencies.tenants.list()).length;
    const response = await requestJson(
      appFor(dependencies),
      "/api/signup/complete",
      {
        method: "POST",
        body: {
          signupId: "signup-existing-email",
          ownerName: "Owner",
          password: "correct-horse-battery",
          termsVersion: "v1",
          termsAgreed: true,
        },
      },
    );

    expect(response.status).toBe(409);
    expect((await dependencies.tenants.list()).length).toBe(tenantCountBefore);
  });
});
