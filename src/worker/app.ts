import { Hono } from "hono";
import { judgeTenantUsageAccess } from "../domain/billing/Subscription";
import { toCsv } from "../domain/csv/toCsv";
import { isAllowedImportUrl } from "../domain/import/allowedImportHosts";
import { invitationTokenHash } from "../domain/invitation/invitationTokenHash";
import { notifyOperatorImmediately } from "../domain/operatorNotice/notifyOperator";
import {
  canPerform,
  permissionItems,
} from "../domain/permission/permissionItems";
import { sessionTokenHash } from "../domain/session/sessionTokenHash";
import { acceptAccountInvitation } from "../domain/usecase/AccountInvitationAccept";
import type { SignupVerificationMailer } from "../domain/usecase/adapter-interface/mail/SignupVerificationMailer";
import { runDataImport } from "../domain/usecase/DataImportRun";
import { askQuestion } from "../domain/usecase/QuestionAsk";
import { completeSignup } from "../domain/usecase/SignupComplete";
import { verifySignupEmail } from "../domain/usecase/SignupEmailVerify";
import { startSignup } from "../domain/usecase/SignupStart";
import { resolveSpotSupportRequest } from "../domain/usecase/SpotSupportRequestResolve";
import { finishSsoLogin } from "../domain/usecase/SsoLoginFinish";
import { startSsoLogin } from "../domain/usecase/SsoLoginStart";
import { isPasswordLoginBlockedBySso } from "../domain/usecase/SsoPasswordLoginPolicy";
import { applyStripeWebhookEvent } from "../domain/usecase/StripeWebhookEventApply";
import { startSubscriptionCheckout } from "../domain/usecase/SubscriptionCheckoutStart";
import { viewSubscriptionConfirmation } from "../domain/usecase/SubscriptionConfirmationView";
import { startSubscriptionPortal } from "../domain/usecase/SubscriptionPortalStart";
import { saveTenantSsoSettings } from "../domain/usecase/TenantSsoSettingsSave";
import { loginUser } from "../domain/usecase/UserLogin";
import { toPublicUser } from "../domain/user/toPublicUser";
import type { WorkerDependencies } from "./index";

type Dependencies = WorkerDependencies & {
  allowedImportHosts: readonly string[];
  gitCommit?: string;
  allowUnlimitedEntryForLocalDevelopment?: boolean;
  entryRateLimit?: {
    ipAndEmail: RateLimitBinding;
    ip: RateLimitBinding;
  };
  signupMailer?: SignupVerificationMailer;
};
export type RateLimitBinding = {
  limit(options: { key: string }): Promise<{ success: boolean }>;
};
const jsonError = (code: string, message: string, status: number) =>
  new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { "content-type": "application/json" },
  });
const plainError = (error: string, status: number) =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: { "content-type": "application/json" },
  });
const rateLimitResponse = () =>
  jsonError("RATE_LIMITED", "Too many requests", 429);
const ENTRY_RATE_LIMIT_UNAVAILABLE_LOG =
  "entry rate limit bindings are missing: login and invitation entries refuse requests";
const entryRateLimitUnavailableResponse = () => {
  console.error(ENTRY_RATE_LIMIT_UNAVAILABLE_LOG);
  return jsonError(
    "RATE_LIMIT_UNAVAILABLE",
    "Entry rate limit is not configured",
    503,
  );
};
const clientIpOf = (request: Request) =>
  request.headers.get("cf-connecting-ip") ?? "unknown";
const SSO_KEY_UNAVAILABLE_LOG =
  "SSO_SECRET_ENCRYPTION_KEY is missing or invalid: SSO routes answer 503 until it holds a 32-byte key in base64 or base64url";
const bodyOf = async (request: Request): Promise<Record<string, unknown>> => {
  try {
    return (await request.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
};
class TenantContextRequiredError extends Error {}
const tenantIdOf = (identity: {
  user: { tenantId: string | null };
}): string => {
  if (!identity.user.tenantId)
    throw new TenantContextRequiredError(
      "Enter a tenant before using this route",
    );
  return identity.user.tenantId;
};
const isOwnerRole = (role: { isOwner?: boolean; is_owner?: boolean }) =>
  role.isOwner === true || role.is_owner === true;
const questionsForSupport = (
  questions: { id: string; text: string }[],
  questionId: string,
) => questions.find((question) => question.id === questionId)?.text ?? "";
const answerCitations = async (
  dependencies: Dependencies,
  tenantId: string,
  answer: { rows: Record<string, string | number | null>[] } | null,
) => {
  if (!answer) return [];
  const source = (await dependencies.dataSources.listByTenant(tenantId)).find(
    (item) => !item.stopped,
  );
  if (!source) return [];
  const importId = await dependencies.importedRows.latestImportId(
    tenantId,
    source.id,
  );
  if (!importId) return [];
  const imports = dependencies.importedRows.listBySource
    ? await dependencies.importedRows.listBySource(tenantId, source.id)
    : [];
  const imported = imports.find((item: { id: string }) => item.id === importId);
  return [
    {
      dataSourceName: source.name,
      importId,
      executedAt:
        imported?.executedAt ??
        dependencies.clock?.now?.() ??
        new Date().toISOString(),
    },
  ];
};
const auditDetail = (
  targetType: string,
  targetId: string | null,
  changes: Record<string, { before: unknown; after: unknown }> | null,
) => JSON.stringify({ targetType, targetId, changes });
const changedFields = (
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: string[],
) => {
  const changes: Record<string, { before: unknown; after: unknown }> = {};
  for (const field of fields) {
    const beforeValue = before[field] ?? null;
    const afterValue = after[field] ?? null;
    if (JSON.stringify(beforeValue) !== JSON.stringify(afterValue))
      changes[field] = { before: beforeValue, after: afterValue };
  }
  return changes;
};

export const createWorkerApp = (dependencies: Dependencies) => {
  const app = new Hono();
  app.use("*", async (c, next) => {
    await next();
    if (c.res.status >= 400 && c.res.status < 500) {
      await dependencies.operatorErrorRecords.save({
        id: dependencies.ids.next(),
        occurredAt: now(),
        category: "clientError",
        detail: `${c.req.method} ${c.req.path} ${c.res.status} ${c.res.statusText || "error"}`,
        summarizedAt: null,
      });
    }
  });
  app.onError(async (error) => {
    if (error instanceof TenantContextRequiredError)
      return jsonError("TENANT_CONTEXT_REQUIRED", error.message, 403);
    console.error(error);
    try {
      const notificationResult = await notifyOperatorImmediately(dependencies, {
        category: "serverError",
        detail: error instanceof Error ? error.message : String(error),
        occurredAt: now(),
      });
      console.error(notificationResult);
    } catch (notificationError) {
      console.error(notificationError);
    }
    return jsonError(
      "INTERNAL_SERVER_ERROR",
      error instanceof Error ? error.message : "Internal Server Error",
      500,
    );
  });
  const now = () => dependencies.clock?.now?.() ?? new Date().toISOString();
  const userFor = async (request: Request) => {
    const cookieHeader = request.headers.get("cookie") ?? "";
    const cookie = cookieHeader.match(/(?:^|; )session=([^;]+)/)?.[1];
    if (!cookie) return null;
    const userId = await dependencies.sessions.findUserIdByTokenHash(
      await sessionTokenHash(cookie),
    );
    if (!userId) return null;
    const user = await dependencies.users.findById(userId);
    if (!user || user.suspended) return null;
    const selectedTenantId = user.isSuperAdmin
      ? (cookieHeader.match(/(?:^|; )tenant_context=([^;]+)/)?.[1] ?? null)
      : user.tenantId;
    const tenant = selectedTenantId
      ? await dependencies.tenants.findById(selectedTenantId)
      : null;
    if (tenant?.suspended) return null;
    const scopedUser =
      selectedTenantId === user.tenantId
        ? user
        : { ...user, tenantId: selectedTenantId };
    const roles = scopedUser.tenantId
      ? await dependencies.roles.listForUser(user.id)
      : [];
    const grants = roles.flatMap((role) => role.grants);
    return { user: scopedUser, tenant, roles, grants };
  };
  const auth = async (
    request: Request,
    permission?: string,
    sourceId: string | null = null,
  ) => {
    const identity = await userFor(request);
    if (!identity)
      return {
        response: jsonError("UNAUTHENTICATED", "Authentication required", 401),
      } as const;
    if (
      !identity.user.isSuperAdmin &&
      permission &&
      !canPerform(identity.grants, permission, sourceId)
    )
      return {
        response: jsonError("FORBIDDEN", "Permission required", 403),
      } as const;
    return { identity } as const;
  };
  const validateRequestedRoles = async (
    roleIds: string[],
    tenantId: string,
    actor: { id: string; isSuperAdmin: boolean },
  ) => {
    const roles = await Promise.all(
      roleIds.map((roleId) => dependencies.roles.findById(roleId)),
    );
    if (roles.some((role) => !role || role.tenantId !== tenantId))
      return jsonError("FORBIDDEN", "Role is outside the tenant", 403);
    if (roles.some((role) => role?.isOwner) && !actor.isSuperAdmin) {
      const actorRoles = await dependencies.roles.listForUser(actor.id);
      if (
        !actorRoles.some((role) => role.tenantId === tenantId && role.isOwner)
      )
        return jsonError("FORBIDDEN", "Owner role requires an Owner", 403);
    }
    return null;
  };
  app.use("/api/*", async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (
      !dependencies.billingEnabled ||
      path.startsWith("/api/auth/") ||
      path.startsWith("/api/invitations/") ||
      path.startsWith("/api/admin/") ||
      path.startsWith("/api/billing/") ||
      path === "/api/stripe/webhook"
    )
      return next();
    const identity = await userFor(c.req.raw);
    if (!identity || identity.user.isSuperAdmin || !identity.user.tenantId)
      return next();
    const record = (await dependencies.subscriptions.findByTenantId(
      identity.user.tenantId,
    )) ?? {
      tenantId: identity.user.tenantId,
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      paidThroughIso: null,
      cancelAtPeriodEnd: false,
      paymentFailing: false,
      contractEndedAtIso: null,
      lastInvoiceEventCreatedIso: null,
      lastSubscriptionEventCreatedIso: null,
    };
    const operation = path.endsWith("/csv")
      ? ("export" as const)
      : ("other" as const);
    const access = judgeTenantUsageAccess({ record, nowIso: now(), operation });
    if (!access.allowed)
      return jsonError("TENANT_USAGE_DENIED", access.reason, 403);
    return next();
  });
  app.post("/api/billing/checkout-session", async (c) => {
    if (!dependencies.billingEnabled)
      return jsonError("NOT_FOUND", "Not found", 404);
    if (!dependencies.publicBaseUrl)
      return jsonError(
        "PUBLIC_BASE_URL_NOT_CONFIGURED",
        "PUBLIC_BASE_URL is not configured",
        500,
      );
    const a = await auth(c.req.raw);
    if (a.response) return a.response;
    const tenantId = tenantIdOf(a.identity);
    if (!a.identity.roles.some(isOwnerRole))
      return jsonError("FORBIDDEN", "Owner required", 403);
    const result = await startSubscriptionCheckout(
      {
        subscriptions: dependencies.subscriptions,
        payment: dependencies.payment,
      },
      {
        tenantId,
        customerEmail: a.identity.user.email,
        successUrl: `${dependencies.publicBaseUrl}/billing/success`,
        cancelUrl: `${dependencies.publicBaseUrl}/billing/cancel`,
      },
    );
    if (!result.ok)
      return jsonError(
        result.reason.toUpperCase(),
        "Checkout cannot be started",
        409,
      );
    return c.json({ url: result.checkoutUrl });
  });
  app.post("/api/billing/portal-session", async (c) => {
    if (!dependencies.billingEnabled)
      return jsonError("NOT_FOUND", "Not found", 404);
    if (!dependencies.publicBaseUrl)
      return jsonError(
        "PUBLIC_BASE_URL_NOT_CONFIGURED",
        "PUBLIC_BASE_URL is not configured",
        500,
      );
    const a = await auth(c.req.raw);
    if (a.response) return a.response;
    const tenantId = tenantIdOf(a.identity);
    if (!a.identity.roles.some(isOwnerRole))
      return jsonError("FORBIDDEN", "Owner required", 403);
    const result = await startSubscriptionPortal(
      {
        subscriptions: dependencies.subscriptions,
        payment: dependencies.payment,
      },
      { tenantId, returnUrl: `${dependencies.publicBaseUrl}/billing` },
    );
    if (!result.ok)
      return jsonError("NO_SUBSCRIPTION", "Subscription required", 404);
    return c.json({ url: result.portalUrl });
  });
  app.post("/api/stripe/webhook", async (c) => {
    const result = await applyStripeWebhookEvent(
      {
        subscriptions: dependencies.subscriptions,
        stripeEvents: dependencies.stripeEvents,
        payment: dependencies.payment,
      },
      {
        rawBody: await c.req.raw.text(),
        signatureHeader: c.req.header("stripe-signature") ?? null,
        nowIso: now(),
      },
    );
    if (!result.ok && result.reason === "subscription_not_recorded")
      return jsonError(
        "SUBSCRIPTION_NOT_RECORDED",
        "Webhook deferred until the subscription is recorded",
        503,
      );
    if (!result.ok && result.reason === "concurrent_update")
      return jsonError(
        "SUBSCRIPTION_UPDATE_CONFLICT",
        "Webhook deferred after a concurrent subscription update",
        503,
      );
    if (!result.ok)
      return jsonError(
        result.reason === "signature_invalid"
          ? "SIGNATURE_INVALID"
          : "MALFORMED",
        "Webhook rejected",
        400,
      );
    return c.json(result);
  });
  app.post("/api/signup", async (c) => {
    if (!dependencies.billingEnabled)
      return jsonError("NOT_FOUND", "Not found", 404);
    if (dependencies.entryRateLimit) {
      const result = await dependencies.entryRateLimit.ip.limit({
        key: `ip:${clientIpOf(c.req.raw)}`,
      });
      if (!result.success) return rateLimitResponse();
    } else if (dependencies.allowUnlimitedEntryForLocalDevelopment !== true)
      return entryRateLimitUnavailableResponse();
    if (!dependencies.signupMailer)
      return jsonError(
        "SIGNUP_MAILER_NOT_CONFIGURED",
        "Signup verification email is not configured",
        503,
      );
    const input = await bodyOf(c.req.raw);
    const result = await startSignup(
      {
        signups: dependencies.signups,
        mailer: dependencies.signupMailer,
        clock: () => new Date(now()),
        newId: () => dependencies.ids.next(),
      },
      { email: String(input.email ?? "").trim() },
    );
    return result.ok
      ? c.json(result)
      : jsonError(result.reason.toUpperCase(), "Invalid email", 400);
  });
  app.post("/api/signup/verify", async (c) => {
    if (!dependencies.billingEnabled)
      return jsonError("NOT_FOUND", "Not found", 404);
    const input = await bodyOf(c.req.raw);
    const result = await verifySignupEmail(
      {
        signups: dependencies.signups,
        clock: () => new Date(now()),
      },
      {
        signupId: String(input.signupId ?? ""),
        code: String(input.code ?? ""),
      },
    );
    if (result.ok) return c.json(result);
    return result.reason === "too_many_attempts"
      ? jsonError("TOO_MANY_ATTEMPTS", "Too many wrong codes", 429)
      : jsonError(
          result.reason.toUpperCase(),
          "Signup verification failed",
          400,
        );
  });
  app.post("/api/signup/complete", async (c) => {
    if (!dependencies.billingEnabled)
      return jsonError("NOT_FOUND", "Not found", 404);
    if (!dependencies.currentTermsVersion)
      return jsonError(
        "TERMS_VERSION_NOT_CONFIGURED",
        "TERMS_VERSION is not configured",
        500,
      );
    const input = await bodyOf(c.req.raw);
    const result = await completeSignup(
      {
        signups: dependencies.signups,
        tenants: dependencies.tenants,
        users: dependencies.users,
        clock: () => new Date(now()),
        newId: () => dependencies.ids.next(),
        currentTermsVersion: dependencies.currentTermsVersion,
        monthlyAiCapUsdMicros: Math.round(
          dependencies.monthlyAiCostLimitUsd * 1_000_000,
        ),
        passwordHasher: dependencies.passwordHasher,
      },
      {
        signupId: String(input.signupId ?? ""),
        ownerName: String(input.ownerName ?? ""),
        password: typeof input.password === "string" ? input.password : "",
        termsVersion: String(input.termsVersion ?? ""),
        termsAgreed: input.termsAgreed === true,
      },
    );
    if (result.ok) return c.json(result);
    return result.reason === "password_length_invalid"
      ? jsonError("PASSWORD_LENGTH_INVALID", "Password length is invalid", 400)
      : jsonError(
          result.reason.toUpperCase(),
          "Signup cannot be completed",
          409,
        );
  });
  app.get("/api/subscription/confirmation", async (c) => {
    if (!dependencies.billingEnabled)
      return jsonError("NOT_FOUND", "Not found", 404);
    if (dependencies.monthlyAiCostLimitUsd === null)
      return jsonError(
        "MONTHLY_AI_COST_LIMIT_NOT_CONFIGURED",
        "MONTHLY_AI_COST_LIMIT_USD is not configured",
        500,
      );
    // The price is read from the Stripe price that Checkout charges, so the
    // amount shown on the confirmation screen is the amount billed.
    let price: number;
    try {
      price = await dependencies.payment.retrievePriceAmountJpyIncludingTax();
    } catch {
      return jsonError(
        "SUBSCRIPTION_PRICE_UNAVAILABLE",
        "Subscription price could not be read from the payment provider",
        503,
      );
    }
    return c.json(
      viewSubscriptionConfirmation({
        productName: dependencies.productName,
        monthlyPriceIncludingTaxJpy: price,
        monthlyAiCostLimitUsd: dependencies.monthlyAiCostLimitUsd,
      }),
    );
  });
  app.post("/api/auth/login", async (c) => {
    const input = await bodyOf(c.req.raw);
    const loginEmail = String(input.email ?? "");
    const normalizedLoginEmail = loginEmail.trim().toLowerCase();
    if (dependencies.entryRateLimit) {
      const ip = clientIpOf(c.req.raw);
      const [ipAndEmail, ipOnly] = await Promise.all([
        dependencies.entryRateLimit.ipAndEmail.limit({
          key: `ip:${ip}|email:${normalizedLoginEmail}`,
        }),
        dependencies.entryRateLimit.ip.limit({ key: `ip:${ip}` }),
      ]);
      if (!ipAndEmail.success || !ipOnly.success) return rateLimitResponse();
    } else if (dependencies.allowUnlimitedEntryForLocalDevelopment !== true)
      return entryRateLimitUnavailableResponse();
    const loginUserRecord = await dependencies.users.findByEmail(loginEmail);
    if (
      loginUserRecord &&
      (await isPasswordLoginBlockedBySso(
        { identityProviders: dependencies.identityProviders },
        {
          tenantId: loginUserRecord.tenantId,
          isSuperAdmin: loginUserRecord.isSuperAdmin,
        },
      ))
    )
      return plainError("sso_required", 403);
    const result = await loginUser(
      {
        users: dependencies.users,
        sessions: dependencies.sessions,
        passwordHasher: dependencies.passwordHasher,
      },
      {
        email: loginEmail,
        password: String(input.password ?? ""),
        nowIso: now(),
      },
    );
    if (!result.ok) {
      const matchedUser = await dependencies.users.findByEmail(
        String(input.email ?? ""),
      );
      await dependencies.auditLogs.save({
        tenantId: matchedUser?.tenantId ?? null,
        userId: matchedUser?.id ?? null,
        action: "auth.login.failure",
        detail: auditDetail("session", null, null),
        occurredAt: now(),
      });
      return jsonError("INVALID_CREDENTIALS", "Login failed", 401);
    }
    const user = await dependencies.users.findById(result.userId);
    await dependencies.auditLogs.save({
      tenantId: user?.tenantId ?? null,
      userId: result.userId,
      action: "auth.login.success",
      detail: auditDetail("session", null, null),
      occurredAt: now(),
    });
    return new Response(
      JSON.stringify({ user: user ? toPublicUser(user) : null }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "set-cookie": `session=${result.sessionToken}; HttpOnly; Secure; SameSite=Lax; Path=/`,
        },
      },
    );
  });
  app.get("/api/sso/:tenantId/start", async (c) => {
    if (!dependencies.secretCipher) {
      console.error(SSO_KEY_UNAVAILABLE_LOG);
      return plainError("sso_not_configured_on_server", 503);
    }
    const origin = new URL(c.req.url).origin;
    const result = await startSsoLogin(
      {
        identityProviders: dependencies.identityProviders,
        attempts: dependencies.ssoAttempts,
        oidc: dependencies.oidc,
      },
      {
        tenantId: c.req.param("tenantId"),
        redirectUri: `${origin}/api/sso/callback`,
        nowIso: now(),
      },
    );
    if (!result.ok)
      return plainError(
        result.reason === "sso_not_configured"
          ? "sso_not_configured"
          : "issuer_unreachable",
        result.reason === "sso_not_configured" ? 404 : 503,
      );
    return new Response(null, {
      status: 302,
      headers: { location: result.authorizationUrl },
    });
  });
  app.get("/api/sso/callback", async (c) => {
    const state = c.req.query("state");
    const code = c.req.query("code");
    if (!dependencies.secretCipher) {
      console.error(SSO_KEY_UNAVAILABLE_LOG);
      return plainError("sso_not_configured_on_server", 503);
    }
    if (!state || !code)
      return new Response(null, {
        status: 302,
        headers: { location: "/login?sso_error=unknown_state" },
      });
    const origin = new URL(c.req.url).origin;
    const result = await finishSsoLogin(
      {
        identityProviders: dependencies.identityProviders,
        attempts: dependencies.ssoAttempts,
        oidc: dependencies.oidc,
        cipher: dependencies.secretCipher,
        users: dependencies.users,
        sessions: dependencies.sessions,
        audit: dependencies.auditLogs,
      },
      {
        state,
        code,
        redirectUri: `${origin}/api/sso/callback`,
        nowIso: now(),
        nowEpochSeconds: Math.floor(Date.parse(now()) / 1000),
      },
    );
    if (!result.ok)
      return new Response(null, {
        status: 302,
        headers: { location: `/login?sso_error=${result.reason}` },
      });
    return new Response(null, {
      status: 302,
      headers: {
        location: "/",
        "set-cookie": `session=${result.sessionToken}; HttpOnly; Secure; SameSite=Lax; Path=/`,
      },
    });
  });
  app.post("/api/auth/logout", async (c) => {
    const cookie = c.req
      .header("cookie")
      ?.match(/(?:^|; )session=([^;]+)/)?.[1];
    if (cookie) {
      const tokenHash = await sessionTokenHash(cookie);
      const userId =
        await dependencies.sessions.findUserIdByTokenHash(tokenHash);
      await dependencies.sessions.revoke(tokenHash);
      const user = userId ? await dependencies.users.findById(userId) : null;
      if (user) {
        await dependencies.auditLogs.save({
          tenantId: user.tenantId,
          userId: user.id,
          action: "auth.logout",
          detail: auditDetail("session", null, null),
          occurredAt: now(),
        });
      }
    }
    return new Response(null, { status: 204 });
  });
  app.get("/api/auth/me", async (c) => {
    const identity = await userFor(c.req.raw);
    if (!identity)
      return jsonError("UNAUTHENTICATED", "Authentication required", 401);
    return c.json({
      user: {
        id: identity.user.id,
        name: identity.user.displayName,
        email: identity.user.email,
        isSuperAdmin: identity.user.isSuperAdmin,
        tenantId: identity.user.tenantId,
        tenantName: identity.tenant?.name ?? null,
        roleNames: identity.roles.map((role) => role.name),
        permissions: identity.grants,
      },
    });
  });
  app.post("/api/invitations/:token/accept", async (c) => {
    if (dependencies.entryRateLimit) {
      const result = await dependencies.entryRateLimit.ip.limit({
        key: `ip:${clientIpOf(c.req.raw)}`,
      });
      if (!result.success) return rateLimitResponse();
    } else if (dependencies.allowUnlimitedEntryForLocalDevelopment !== true)
      return entryRateLimitUnavailableResponse();
    const input = await bodyOf(c.req.raw);
    const rawToken = c.req.param("token");
    const invitation =
      await dependencies.accountInvitations.findByTokenHash(rawToken);
    const invitedUser = invitation
      ? await dependencies.users.findById(invitation.userId)
      : null;
    if (
      invitedUser &&
      (await isPasswordLoginBlockedBySso(
        { identityProviders: dependencies.identityProviders },
        {
          tenantId: invitedUser.tenantId,
          isSuperAdmin: invitedUser.isSuperAdmin,
        },
      ))
    )
      return plainError("sso_required", 403);
    const result = await acceptAccountInvitation(
      {
        invitations: dependencies.accountInvitations,
        users: dependencies.users,
        passwordHasher: dependencies.passwordHasher,
      },
      {
        tokenHash: rawToken,
        password: String(input.password ?? ""),
        nowIso: now(),
      },
    );
    if (!result.ok)
      return jsonError(
        result.reason.toUpperCase(),
        "Invitation cannot be accepted",
        result.reason === "already_used"
          ? 409
          : result.reason === "expired"
            ? 410
            : 404,
      );
    const user = await dependencies.users.findById(result.userId);
    const sessionToken = dependencies.tokens.next();
    await dependencies.sessions.save(
      await sessionTokenHash(sessionToken),
      result.userId,
      new Date(Date.parse(now()) + 12 * 60 * 60 * 1000).toISOString(),
    );
    if (invitation) {
      await dependencies.auditLogs.save({
        tenantId: invitation.tenantId,
        userId: result.userId,
        action: "invitation.accept",
        detail: auditDetail("invitation", invitation.id, null),
        occurredAt: now(),
      });
    }
    return new Response(
      JSON.stringify({ user: user ? toPublicUser(user) : null }),
      {
        status: 201,
        headers: {
          "content-type": "application/json",
          "set-cookie": `session=${sessionToken}; HttpOnly; Secure; SameSite=Lax; Path=/`,
        },
      },
    );
  });
  app.get("/api/invitations/:token", async (c) => {
    if (dependencies.entryRateLimit) {
      const result = await dependencies.entryRateLimit.ip.limit({
        key: `ip:${clientIpOf(c.req.raw)}`,
      });
      if (!result.success) return rateLimitResponse();
    } else if (dependencies.allowUnlimitedEntryForLocalDevelopment !== true)
      return entryRateLimitUnavailableResponse();
    const rawToken = c.req.param("token");
    const invitation =
      await dependencies.accountInvitations.findByTokenHash(rawToken);
    if (!invitation) return jsonError("NOT_FOUND", "Invitation not found", 404);
    if (invitation.usedAt || invitation.expiresAt <= now())
      return jsonError("GONE", "Invitation is no longer usable", 410);
    const user = await dependencies.users.findById(invitation.userId);
    const tenant = await dependencies.tenants.findById(invitation.tenantId);
    if (!user || !tenant)
      return jsonError("NOT_FOUND", "Invitation not found", 404);
    return c.json({
      email: user.email,
      name: user.displayName,
      tenantName: tenant.name,
      expiresAt: invitation.expiresAt,
    });
  });
  app.get("/api/sources", async (c) => {
    const a = await auth(c.req.raw, "data-sources.manage");
    if (a.response) return a.response;
    return c.json({
      sources: await dependencies.dataSources.listByTenant(
        tenantIdOf(a.identity),
      ),
    });
  });
  app.post("/api/sources", async (c) => {
    const a = await auth(c.req.raw, "data-sources.manage");
    if (a.response) return a.response;
    const input = await bodyOf(c.req.raw);
    const urls = Array.isArray(input.urls) ? input.urls : [];
    if (
      urls.some(
        (url: unknown) =>
          !isAllowedImportUrl(url, dependencies.allowedImportHosts),
      )
    )
      return jsonError(
        "INVALID_SOURCE_URL",
        "Only URLs on the allowed import hosts are accepted",
        400,
      );
    const source = {
      id: dependencies.ids.next(),
      tenantId: tenantIdOf(a.identity),
      name: String(input.name ?? ""),
      sourceUrl: String(urls[0] ?? ""),
      urls,
      stopped: false,
    };
    await dependencies.dataSources.save(source);
    await dependencies.auditLogs.save({
      tenantId: source.tenantId,
      userId: a.identity.user.id,
      action: "source.create",
      detail: auditDetail("data_source", source.id, null),
      occurredAt: now(),
    });
    return c.json({ source }, 201);
  });
  app.get("/api/sources/:id", async (c) => {
    const a = await auth(c.req.raw, "data-sources.manage", c.req.param("id"));
    if (a.response) return a.response;
    const source = await dependencies.dataSources.findById(c.req.param("id"));
    if (!source || source.tenantId !== tenantIdOf(a.identity))
      return jsonError("NOT_FOUND", "Source not found", 404);
    await dependencies.auditLogs.save({
      tenantId: tenantIdOf(a.identity),
      userId: a.identity.user.id,
      action: "source.view",
      detail: source.id,
      occurredAt: now(),
    });
    const importId = await dependencies.importedRows.latestImportId(
      tenantIdOf(a.identity),
      source.id,
    );
    return c.json({
      source,
      imports: dependencies.importedRows.listBySource
        ? await dependencies.importedRows.listBySource(
            tenantIdOf(a.identity),
            source.id,
          )
        : [],
      rows: importId
        ? (
            await dependencies.importedRows.rowsOfImport(
              tenantIdOf(a.identity),
              importId,
            )
          ).map((row) => row.fields)
        : [],
    });
  });
  app.post("/api/sources/:id/imports", async (c) => {
    const a = await auth(c.req.raw, "imports.run", c.req.param("id"));
    if (a.response) return a.response;
    const source = await dependencies.dataSources.findById(c.req.param("id"));
    if (!source || source.tenantId !== tenantIdOf(a.identity))
      return jsonError("NOT_FOUND", "Source not found", 404);
    const input = await bodyOf(c.req.raw);
    const urls = Array.isArray(input.urls)
      ? input.urls.filter((url: unknown) =>
          isAllowedImportUrl(url, dependencies.allowedImportHosts),
        )
      : (source.urls ?? [source.sourceUrl]);
    const importId = dependencies.ids.next();
    const result = await runDataImport(
      {
        dataSources: dependencies.dataSources,
        imports: dependencies.importedRows,
        fetchPage: dependencies.importPage,
      },
      {
        tenantId: tenantIdOf(a.identity),
        dataSourceId: source.id,
        executedByUserId: a.identity.user.id,
        importId,
        executedAt: now(),
        pageUrls: urls,
      },
    );
    if (!result.ok)
      return jsonError(result.reason.toUpperCase(), "Import failed", 400);
    await dependencies.auditLogs.save({
      tenantId: source.tenantId,
      userId: a.identity.user.id,
      action: "source.import",
      detail: auditDetail("data_source", source.id, null),
      occurredAt: now(),
    });
    return c.json(
      {
        import: {
          id: importId,
          rowCount: result.rowCount,
          status: "completed",
          executedAt: now(),
        },
      },
      201,
    );
  });
  app.patch("/api/sources/:id", async (c) => {
    const a = await auth(c.req.raw, "data-sources.manage", c.req.param("id"));
    if (a.response) return a.response;
    const source = await dependencies.dataSources.findById(c.req.param("id"));
    if (!source || source.tenantId !== tenantIdOf(a.identity))
      return jsonError("NOT_FOUND", "Source not found", 404);
    const input = await bodyOf(c.req.raw);
    const updated = { ...source, stopped: Boolean(input.disabled) };
    await dependencies.dataSources.save(updated);
    await dependencies.auditLogs.save({
      tenantId: updated.tenantId,
      userId: a.identity.user.id,
      action: "source.update",
      detail: auditDetail(
        "data_source",
        updated.id,
        changedFields(source, updated, ["stopped"]),
      ),
      occurredAt: now(),
    });
    return c.json({ source: updated });
  });
  app.get("/api/questions/:id/csv", async (c) => {
    const a = await auth(c.req.raw, "request-results.view");
    if (a.response) return a.response;
    const question = dependencies.questions.listByTenant
      ? (
          await dependencies.questions.listByTenant(tenantIdOf(a.identity))
        ).find((item) => item.id === c.req.param("id"))
      : null;
    if (!question) {
      const answer = await dependencies.questions.findAnswerByQuestionId(
        c.req.param("id"),
      );
      if (answer) return jsonError("NOT_FOUND", "Question not found", 404);
    }
    const answer = await dependencies.questions.findAnswerByQuestionId(
      c.req.param("id"),
    );
    return new Response(
      toCsv(answer?.columns ?? ["store_name"], answer?.rows ?? []),
      { status: 200, headers: { "content-type": "text/csv; charset=utf-8" } },
    );
  });
  app.get("/api/questions", async (c) => {
    const a = await auth(c.req.raw, "requests.create-and-view");
    if (a.response) return a.response;
    const questions = dependencies.questions.listByTenant
      ? await dependencies.questions.listByTenant(tenantIdOf(a.identity))
      : [];
    const supports = await dependencies.spotSupportRequests.listByTenant(
      tenantIdOf(a.identity),
    );
    return c.json({
      questions: await Promise.all(
        questions.map(async (question) => ({
          ...question,
          status:
            question.status ??
            (supports.some((support) => support.questionId === question.id)
              ? "escalated"
              : (await dependencies.questions.findAnswerByQuestionId(
                    question.id,
                  ))
                ? "answered"
                : "pending"),
        })),
      ),
    });
  });
  app.get("/api/questions/:id", async (c) => {
    const a = await auth(c.req.raw, "request-results.view");
    if (a.response) return a.response;
    const question = dependencies.questions.listByTenant
      ? (
          await dependencies.questions.listByTenant(tenantIdOf(a.identity))
        ).find((item) => item.id === c.req.param("id"))
      : null;
    if (!question) return jsonError("NOT_FOUND", "Question not found", 404);
    const answer = await dependencies.questions.findAnswerByQuestionId(
      c.req.param("id"),
    );
    const support = dependencies.spotSupportRequests.findById
      ? await dependencies.spotSupportRequests.findById(
          `${c.req.param("id")}-spot-support`,
        )
      : null;
    const citations = await answerCitations(
      dependencies,
      tenantIdOf(a.identity),
      answer,
    );
    return c.json({
      question: {
        ...question,
        status:
          question.status ??
          (support ? "escalated" : answer ? "answered" : "pending"),
      },
      answer: answer ? { ...answer, citations } : null,
      spotSupportRequest: support,
    });
  });
  app.post("/api/questions", async (c) => {
    const a = await auth(c.req.raw, "requests.create-and-view");
    if (a.response) return a.response;
    const input = await bodyOf(c.req.raw);
    const questionId = dependencies.ids.next();
    const tenant = a.identity.tenant;
    const result = await askQuestion(
      {
        questions: dependencies.questions,
        answers: dependencies.questions,
        spotRequests: dependencies.spotSupportRequests,
        aiUsage: dependencies.aiUsage,
        model: dependencies.model,
        sqlExecutor: dependencies.sqlExecutor,
        imports: dependencies.importedRows,
        dataSources: dependencies.dataSources,
        audit: dependencies.auditLogs,
        terms: dependencies.terms,
        rules: dependencies.rules,
        emailSender: dependencies.emailSender,
        aiCapNoticeRepository: dependencies.aiCapNoticeRepository,
        listTenantOwnerEmails: async (tenantId) => {
          const users =
            (await dependencies.users.listByTenant?.(tenantId)) ?? [];
          const ownerUsers = await Promise.all(
            users.map(async (user) =>
              (await dependencies.roles.listForUser(user.id)).some(
                (role) => role.tenantId === tenantId && role.isOwner,
              )
                ? user.email
                : null,
            ),
          );
          return ownerUsers.filter((email): email is string => email !== null);
        },
        mailFromAddress: dependencies.mailFrom ?? "",
        operatorEmail: dependencies.operatorEmail,
      },
      {
        tenantId: tenantIdOf(a.identity),
        userId: a.identity.user.id,
        questionId,
        questionText: String(input.text ?? ""),
        nowIso: now(),
        monthIso: now().slice(0, 7),
        monthlyCapUsdMicros: tenant?.monthlyAiCapUsdMicros ?? 50_000_000,
        tenantNotifyEmail: tenant?.notifyEmail ?? null,
        aiBlankThreshold:
          typeof tenant?.blankRatioThreshold === "number"
            ? tenant.blankRatioThreshold
            : 0.2,
      },
    );
    if (!result.ok)
      return jsonError(
        result.reason.toUpperCase(),
        "Question could not be answered",
        result.reason === "cost_cap_reached" ? 429 : 400,
      );
    return c.json(
      {
        question: {
          id: questionId,
          text: String(input.text ?? ""),
          status:
            result.status === "spot_support" ? "escalated" : result.status,
        },
        answer:
          result.status === "answered"
            ? {
                ...result.answer,
                citations: await answerCitations(
                  dependencies,
                  tenantIdOf(a.identity),
                  result.answer,
                ),
              }
            : null,
        spotSupportRequest:
          result.status === "spot_support" ? result.spotRequest : null,
      },
      201,
    );
  });
  app.get("/api/spot-support-requests", async (c) => {
    const a = await auth(c.req.raw, "spot-support.handle");
    if (a.response) return a.response;
    const supportQuestions = dependencies.questions.listByTenant
      ? await dependencies.questions.listByTenant(tenantIdOf(a.identity))
      : [];
    return c.json({
      requests: (
        await dependencies.spotSupportRequests.listByTenant(
          tenantIdOf(a.identity),
        )
      ).map((request) => ({
        id: request.id,
        questionText: questionsForSupport(supportQuestions, request.questionId),
        reason: request.reason,
      })),
    });
  });
  app.patch("/api/spot-support-requests/:id", async (c) => {
    const a = await auth(c.req.raw, "spot-support.handle");
    if (a.response) return a.response;
    const request = await dependencies.spotSupportRequests.findById(
      c.req.param("id"),
    );
    if (!request || request.tenantId !== tenantIdOf(a.identity))
      return jsonError("NOT_FOUND", "Request not found", 404);
    const input = await bodyOf(c.req.raw);
    const result = await resolveSpotSupportRequest(
      { spotRequests: dependencies.spotSupportRequests },
      {
        tenantId: tenantIdOf(a.identity),
        spotRequestId: request.id,
        resolutionNote: String(input.resolution ?? ""),
      },
    );
    if (!result.ok)
      return jsonError(
        result.reason.toUpperCase(),
        "Request cannot be resolved",
        400,
      );
    await dependencies.auditLogs.save({
      tenantId: request.tenantId,
      userId: a.identity.user.id,
      action: "spot-support.update",
      detail: auditDetail("spot_support_request", request.id, null),
      occurredAt: now(),
    });
    for (const term of Array.isArray(input.terms) ? input.terms : []) {
      const termInput = term as Record<string, unknown>;
      const tenantId = tenantIdOf(a.identity);
      const existing = (await dependencies.terms.listByTenant(tenantId)).find(
        (item) => item.name === String(termInput.name),
      );
      const value = {
        id: existing?.id ?? dependencies.ids.next(),
        tenantId,
        name: String(termInput.name),
        definition: String(termInput.definition),
      };
      await dependencies.terms.save(value);
      await dependencies.auditLogs.save({
        tenantId: value.tenantId,
        userId: a.identity.user.id,
        action: existing ? "term.update" : "term.create",
        detail: existing
          ? auditDetail(
              "term",
              existing.id,
              changedFields(existing, value, ["definition"]),
            )
          : auditDetail("term", value.id, null),
        occurredAt: now(),
      });
    }
    for (const rule of Array.isArray(input.rules) ? input.rules : []) {
      const ruleInput = rule as Record<string, unknown>;
      const value = {
        id: dependencies.ids.next(),
        tenantId: tenantIdOf(a.identity),
        description: String(ruleInput.description),
      };
      await dependencies.rules.save(value);
      await dependencies.auditLogs.save({
        tenantId: value.tenantId,
        userId: a.identity.user.id,
        action: "rule.create",
        detail: auditDetail("rule", value.id, null),
        occurredAt: now(),
      });
    }
    return c.json({ request: { ...request, status: "resolved" } });
  });
  app.get("/api/spot-support-requests/:id", async (c) => {
    const a = await auth(c.req.raw, "spot-support.handle");
    if (a.response) return a.response;
    const request = await dependencies.spotSupportRequests.findById(
      c.req.param("id"),
    );
    if (!request || request.tenantId !== tenantIdOf(a.identity))
      return jsonError("NOT_FOUND", "Request not found", 404);
    return c.json({ request });
  });
  app.get("/api/users", async (c) => {
    const a = await auth(c.req.raw, "users.manage");
    if (a.response) return a.response;
    const users = dependencies.users.listByTenant
      ? await dependencies.users.listByTenant(tenantIdOf(a.identity))
      : [];
    return c.json({ users: users.map(toPublicUser) });
  });
  app.patch("/api/users/:id", async (c) => {
    const a = await auth(c.req.raw, "users.manage");
    if (a.response) return a.response;
    const user = await dependencies.users.findById(c.req.param("id"));
    if (!user || user.tenantId !== tenantIdOf(a.identity))
      return jsonError("NOT_FOUND", "User not found", 404);
    const input = await bodyOf(c.req.raw);
    const requestedRoleIds = Array.isArray(input.roleIds)
      ? input.roleIds.map((roleId) => String(roleId))
      : [];
    const roleValidationResponse = await validateRequestedRoles(
      requestedRoleIds,
      tenantIdOf(a.identity),
      a.identity.user,
    );
    if (roleValidationResponse) return roleValidationResponse;
    const beforeRoleIds = (await dependencies.roles.listForUser(user.id))
      .map((role) => role.id)
      .sort();
    const updated = {
      ...user,
      suspended: Boolean(input.disabled ?? user.suspended),
    };
    await dependencies.users.save(updated);
    for (const roleId of requestedRoleIds)
      await dependencies.roles.assign(user.id, roleId);
    const afterRoleIds = [
      ...new Set([...beforeRoleIds, ...requestedRoleIds]),
    ].sort();
    const suspendedChanges = changedFields(user, updated, ["suspended"]);
    const roleChanges =
      JSON.stringify(beforeRoleIds) === JSON.stringify(afterRoleIds)
        ? null
        : { before: beforeRoleIds, after: afterRoleIds };
    const changes = {
      ...suspendedChanges,
      ...(roleChanges ? { roleIds: roleChanges } : {}),
    };
    await dependencies.auditLogs.save({
      tenantId: tenantIdOf(a.identity),
      userId: a.identity.user.id,
      action: "user.update",
      detail: auditDetail(
        "user",
        user.id,
        Object.keys(changes).length > 0 ? changes : null,
      ),
      occurredAt: now(),
    });
    return c.json({ user: toPublicUser(updated) });
  });
  app.get("/api/roles", async (c) => {
    const a = await auth(c.req.raw, "roles.manage");
    if (a.response) return a.response;
    return c.json({
      roles: await dependencies.roles.listByTenant(tenantIdOf(a.identity)),
    });
  });
  app.post("/api/roles", async (c) => {
    const a = await auth(c.req.raw, "roles.manage");
    if (a.response) return a.response;
    const input = await bodyOf(c.req.raw);
    const grants = Array.isArray(input.grants)
      ? input.grants.map((grant) => ({
          code: String((grant as Record<string, unknown>).code),
          dataSourceId:
            ((grant as Record<string, unknown>).dataSourceId as
              | string
              | null) ?? null,
        }))
      : [];
    if (
      grants.some(
        (grant) =>
          !canPerform(a.identity.grants, grant.code, grant.dataSourceId),
      )
    )
      return jsonError("FORBIDDEN", "Permission required", 403);
    const role = {
      id: dependencies.ids.next(),
      tenantId: tenantIdOf(a.identity),
      name: String(input.name ?? ""),
      grants,
    };
    await dependencies.roles.save(role);
    await dependencies.auditLogs.save({
      tenantId: tenantIdOf(a.identity),
      userId: a.identity.user.id,
      action: "role.create",
      detail: role.id,
      occurredAt: now(),
    });
    return c.json({ role }, 201);
  });
  app.patch("/api/roles/:id", async (c) => {
    const a = await auth(c.req.raw, "roles.manage");
    if (a.response) return a.response;
    const role = await dependencies.roles.findById(c.req.param("id"));
    if (!role || role.tenantId !== tenantIdOf(a.identity))
      return jsonError("NOT_FOUND", "Role not found", 404);
    if (role.isOwner) return jsonError("FORBIDDEN", "Owner role is fixed", 403);
    const input = await bodyOf(c.req.raw);
    const grants = Array.isArray(input.grants)
      ? input.grants.map((grant) => ({
          code: String((grant as Record<string, unknown>).code),
          dataSourceId:
            ((grant as Record<string, unknown>).dataSourceId as
              | string
              | null) ?? null,
        }))
      : role.grants;
    if (
      grants.some(
        (grant) =>
          !canPerform(a.identity.grants, grant.code, grant.dataSourceId),
      )
    )
      return jsonError("FORBIDDEN", "Permission required", 403);
    const updated = { ...role, name: String(input.name ?? role.name), grants };
    await dependencies.roles.save(updated);
    await dependencies.auditLogs.save({
      tenantId: updated.tenantId,
      userId: a.identity.user.id,
      action: "role.update",
      detail: auditDetail(
        "role",
        updated.id,
        changedFields(role, updated, ["name", "grants"]),
      ),
      occurredAt: now(),
    });
    return c.json({ role: updated });
  });
  app.get("/api/invitations", async (c) => {
    const a = await auth(c.req.raw, "invitations.issue");
    if (a.response) return a.response;
    return c.json({
      invitations: dependencies.accountInvitations.listByTenant
        ? await dependencies.accountInvitations.listByTenant(
            tenantIdOf(a.identity),
          )
        : [],
    });
  });
  app.post("/api/invitations", async (c) => {
    const a = await auth(c.req.raw, "invitations.issue");
    if (a.response) return a.response;
    const input = await bodyOf(c.req.raw);
    const roleIds = Array.isArray(input.roleIds)
      ? input.roleIds.map((roleId) => String(roleId))
      : [];
    const roleValidationResponse = await validateRequestedRoles(
      roleIds,
      tenantIdOf(a.identity),
      a.identity.user,
    );
    if (roleValidationResponse) return roleValidationResponse;
    const userId = dependencies.ids.next();
    const token = dependencies.tokens.next();
    await dependencies.users.save({
      id: userId,
      tenantId: tenantIdOf(a.identity),
      email: String(input.email ?? ""),
      displayName: String(input.name ?? ""),
      passwordHash: null,
      isSuperAdmin: false,
      suspended: false,
    });
    for (const roleId of roleIds)
      await dependencies.roles.assign(userId, roleId);
    const invitation = {
      id: dependencies.ids.next(),
      tenantId: tenantIdOf(a.identity),
      userId,
      tokenHash: await invitationTokenHash(token),
      expiresAt: new Date(
        Date.parse(now()) + 72 * 60 * 60 * 1000,
      ).toISOString(),
      usedAt: null,
    };
    await dependencies.accountInvitations.save(invitation);
    await dependencies.auditLogs.save({
      tenantId: invitation.tenantId,
      userId: a.identity.user.id,
      action: "invitation.create",
      detail: auditDetail("invitation", invitation.id, null),
      occurredAt: now(),
    });
    await dependencies.auditLogs.save({
      tenantId: invitation.tenantId,
      userId: a.identity.user.id,
      action: "user.create",
      detail: auditDetail("user", userId, null),
      occurredAt: now(),
    });
    return c.json({ invitationUrl: `/invitations/${token}` }, 201);
  });
  app.get("/api/tenant/sso", async (c) => {
    const a = await auth(c.req.raw, "tenant-settings.manage");
    if (a.response) return a.response;
    if (!dependencies.secretCipher) {
      console.error(SSO_KEY_UNAVAILABLE_LOG);
      return plainError("sso_not_configured_on_server", 503);
    }
    const provider = await dependencies.identityProviders.findByTenantId(
      tenantIdOf(a.identity),
    );
    return provider
      ? c.json({
          configured: true,
          issuer: provider.issuer,
          clientId: provider.clientId,
          enforceSso: provider.enforceSso,
        })
      : c.json({ configured: false });
  });
  app.put("/api/tenant/sso", async (c) => {
    const a = await auth(c.req.raw, "tenant-settings.manage");
    if (a.response) return a.response;
    if (!dependencies.secretCipher) {
      console.error(SSO_KEY_UNAVAILABLE_LOG);
      return plainError("sso_not_configured_on_server", 503);
    }
    const input = await bodyOf(c.req.raw);
    const result = await saveTenantSsoSettings(
      {
        identityProviders: dependencies.identityProviders,
        cipher: dependencies.secretCipher,
        oidc: dependencies.oidc,
        audit: dependencies.auditLogs,
      },
      {
        tenantId: tenantIdOf(a.identity),
        issuer: String(input.issuer ?? ""),
        clientId: String(input.clientId ?? ""),
        clientSecret:
          input.clientSecret === undefined ||
          input.clientSecret === null ||
          input.clientSecret === ""
            ? null
            : String(input.clientSecret),
        enforceSso: Boolean(input.enforceSso),
        nowIso: now(),
        actorUserId: a.identity.user.id,
      },
    );
    return result.ok ? c.json({ ok: true }) : plainError(result.reason, 400);
  });
  app.get("/api/tenant/settings", async (c) => {
    const a = await auth(c.req.raw, "tenant-settings.manage");
    if (a.response) return a.response;
    return c.json({ settings: a.identity.tenant });
  });
  app.patch("/api/tenant/settings", async (c) => {
    const a = await auth(c.req.raw, "tenant-settings.manage");
    if (a.response) return a.response;
    const tenant = a.identity.tenant;
    if (!tenant) return jsonError("NOT_FOUND", "Tenant not found", 404);
    const input = await bodyOf(c.req.raw);
    const updated = {
      ...tenant,
      name: String(input.name ?? tenant.name),
      ...(input.notifyEmail === undefined
        ? {}
        : { notifyEmail: String(input.notifyEmail) }),
      ...(input.showCitations === undefined
        ? {}
        : { showCitations: Boolean(input.showCitations) }),
      monthlyAiCapUsdMicros:
        input.monthlyAiCapUsd === undefined
          ? tenant.monthlyAiCapUsdMicros
          : Number(input.monthlyAiCapUsd) * 1_000_000,
      ...(input.blankRatioThreshold === undefined
        ? {}
        : { blankRatioThreshold: Number(input.blankRatioThreshold) }),
    };
    await dependencies.tenants.save(updated);
    await dependencies.auditLogs.save({
      tenantId: tenant.id,
      userId: a.identity.user.id,
      action: "tenant.settings.update",
      detail: tenant.id,
      occurredAt: now(),
    });
    return c.json({ settings: updated });
  });
  app.get("/api/audit-logs", async (c) => {
    const a = await auth(c.req.raw, "audit-logs.view");
    if (a.response) return a.response;
    const from = c.req.query("from") ?? null;
    const to = c.req.query("to") ?? null;
    const actions = c.req.queries("action") ?? [];
    const limitValue = c.req.query("limit");
    const offsetValue = c.req.query("offset");
    const limit = limitValue === undefined ? 50 : Number(limitValue);
    const offset = offsetValue === undefined ? 0 : Number(offsetValue);
    const validDate = (value: string | null) =>
      value === null ||
      (value.endsWith("Z") && !Number.isNaN(Date.parse(value)));
    const validInteger = (rawValue: string | undefined, value: number) =>
      rawValue === undefined ||
      (/^(0|[1-9][0-9]*)$/.test(rawValue) && Number.isInteger(value));
    if (
      !validDate(from) ||
      !validDate(to) ||
      !validInteger(limitValue, limit) ||
      limit < 1 ||
      limit > 200 ||
      !validInteger(offsetValue, offset) ||
      offset < 0 ||
      (from !== null && to !== null && Date.parse(from) > Date.parse(to))
    )
      return jsonError("INVALID_QUERY", "Invalid audit log query", 400);
    const normalizedFrom =
      from === null ? null : new Date(Date.parse(from)).toISOString();
    const normalizedTo =
      to === null ? null : new Date(Date.parse(to)).toISOString();
    const result = await dependencies.auditLogs.listByTenant(
      tenantIdOf(a.identity),
      { from: normalizedFrom, to: normalizedTo, actions, limit, offset },
    );
    return c.json({ logs: result.records, limit, offset, total: result.total });
  });
  app.get("/api/terms", async (c) => {
    const a = await auth(c.req.raw, "rules-and-terms.manage");
    if (a.response) return a.response;
    return c.json({
      terms: await dependencies.terms.listByTenant(tenantIdOf(a.identity)),
    });
  });
  app.post("/api/terms", async (c) => {
    const a = await auth(c.req.raw, "rules-and-terms.manage");
    if (a.response) return a.response;
    const i = await bodyOf(c.req.raw);
    const value = {
      id: dependencies.ids.next(),
      tenantId: tenantIdOf(a.identity),
      name: String(i.name ?? ""),
      definition: String(i.definition ?? ""),
    };
    await dependencies.terms.save(value);
    await dependencies.auditLogs.save({
      tenantId: value.tenantId,
      userId: a.identity.user.id,
      action: "term.create",
      detail: auditDetail("term", value.id, null),
      occurredAt: now(),
    });
    return c.json({ term: value }, 201);
  });
  app.patch("/api/terms/:id", async (c) => {
    const a = await auth(c.req.raw, "rules-and-terms.manage");
    if (a.response) return a.response;
    const existing = (
      await dependencies.terms.listByTenant(tenantIdOf(a.identity))
    ).find((term) => term.id === c.req.param("id"));
    if (!existing) return jsonError("NOT_FOUND", "Term not found", 404);
    const input = await bodyOf(c.req.raw);
    const updated = {
      ...existing,
      name: String(input.name ?? existing.name),
      definition: String(input.definition ?? existing.definition),
    };
    await dependencies.terms.save(updated);
    await dependencies.auditLogs.save({
      tenantId: updated.tenantId,
      userId: a.identity.user.id,
      action: "term.update",
      detail: auditDetail(
        "term",
        updated.id,
        changedFields(existing, updated, ["name", "definition"]),
      ),
      occurredAt: now(),
    });
    return c.json({ term: updated });
  });
  app.get("/api/rules", async (c) => {
    const a = await auth(c.req.raw, "rules-and-terms.manage");
    if (a.response) return a.response;
    return c.json({
      rules: await dependencies.rules.listByTenant(tenantIdOf(a.identity)),
    });
  });
  app.post("/api/rules", async (c) => {
    const a = await auth(c.req.raw, "rules-and-terms.manage");
    if (a.response) return a.response;
    const i = await bodyOf(c.req.raw);
    const value = {
      id: dependencies.ids.next(),
      tenantId: tenantIdOf(a.identity),
      description: String(i.description ?? i.body ?? ""),
    };
    await dependencies.rules.save(value);
    await dependencies.auditLogs.save({
      tenantId: value.tenantId,
      userId: a.identity.user.id,
      action: "rule.create",
      detail: auditDetail("rule", value.id, null),
      occurredAt: now(),
    });
    return c.json({ rule: value }, 201);
  });
  app.patch("/api/rules/:id", async (c) => {
    const a = await auth(c.req.raw, "rules-and-terms.manage");
    if (a.response) return a.response;
    const existing = (
      await dependencies.rules.listByTenant(tenantIdOf(a.identity))
    ).find((rule) => rule.id === c.req.param("id"));
    if (!existing) return jsonError("NOT_FOUND", "Rule not found", 404);
    const input = await bodyOf(c.req.raw);
    const updated = {
      ...existing,
      description: String(
        input.description ?? input.body ?? existing.description,
      ),
    };
    await dependencies.rules.save(updated);
    await dependencies.auditLogs.save({
      tenantId: updated.tenantId,
      userId: a.identity.user.id,
      action: "rule.update",
      detail: auditDetail(
        "rule",
        updated.id,
        changedFields(existing, updated, ["description"]),
      ),
      occurredAt: now(),
    });
    return c.json({ rule: updated });
  });
  app.get("/api/health", (c) =>
    c.json({ commit: dependencies.gitCommit ?? "development" }),
  );
  app.post("/api/admin/tenants/:tenantId/enter", async (c) => {
    const a = await auth(c.req.raw);
    if (a.response) return a.response;
    if (!a.identity.user.isSuperAdmin)
      return jsonError("FORBIDDEN", "SuperAdmin required", 403);
    const tenant = await dependencies.tenants.findById(c.req.param("tenantId"));
    if (!tenant) return jsonError("NOT_FOUND", "Tenant not found", 404);
    await dependencies.auditLogs.save({
      tenantId: tenant.id,
      userId: a.identity.user.id,
      action: "admin.tenant.enter",
      detail: auditDetail("tenant", tenant.id, null),
      occurredAt: now(),
    });
    return new Response(JSON.stringify({ tenant }), {
      status: 200,
      headers: {
        "content-type": "application/json",
        "set-cookie": `tenant_context=${tenant.id}; HttpOnly; Secure; SameSite=Lax; Path=/`,
      },
    });
  });
  app.get("/api/admin/tenants/:id", async (c) => {
    const a = await auth(c.req.raw);
    if (a.response) return a.response;
    if (!a.identity.user.isSuperAdmin)
      return jsonError("FORBIDDEN", "SuperAdmin required", 403);
    const tenant = await dependencies.tenants.findById(c.req.param("id"));
    return tenant
      ? c.json({ tenant })
      : jsonError("NOT_FOUND", "Tenant not found", 404);
  });
  app.patch("/api/admin/tenants/:id", async (c) => {
    const a = await auth(c.req.raw);
    if (a.response) return a.response;
    if (!a.identity.user.isSuperAdmin)
      return jsonError("FORBIDDEN", "SuperAdmin required", 403);
    const tenant = await dependencies.tenants.findById(c.req.param("id"));
    if (!tenant) return jsonError("NOT_FOUND", "Tenant not found", 404);
    const input = await bodyOf(c.req.raw);
    const updated = { ...tenant, suspended: Boolean(input.suspended) };
    await dependencies.tenants.save(updated);
    await dependencies.auditLogs.save({
      tenantId: updated.id,
      userId: a.identity.user.id,
      action: "admin.tenant.update",
      detail: auditDetail(
        "tenant",
        updated.id,
        changedFields(tenant, updated, ["suspended"]),
      ),
      occurredAt: now(),
    });
    return c.json({ tenant: updated });
  });
  app.post("/api/admin/tenants/:id/owners", async (c) => {
    const a = await auth(c.req.raw);
    if (a.response) return a.response;
    if (!a.identity.user.isSuperAdmin)
      return jsonError("FORBIDDEN", "SuperAdmin required", 403);
    const tenant = await dependencies.tenants.findById(c.req.param("id"));
    if (!tenant) return jsonError("NOT_FOUND", "Tenant not found", 404);
    const input = await bodyOf(c.req.raw);
    const userId = dependencies.ids.next();
    const token = dependencies.tokens.next();
    await dependencies.users.save({
      id: userId,
      tenantId: tenant.id,
      email: String(input.email ?? ""),
      displayName: String(input.name ?? ""),
      passwordHash: null,
      isSuperAdmin: false,
      suspended: false,
    });
    const ownerRole = (await dependencies.roles.listByTenant(tenant.id)).find(
      (role) => role.name === "Owner",
    );
    const role = ownerRole ?? {
      id: dependencies.ids.next(),
      tenantId: tenant.id,
      name: "Owner",
      isOwner: true,
      grants: permissionItems.map((item) => ({
        code: item.code,
        dataSourceId: null,
      })),
    };
    if (!ownerRole) await dependencies.roles.save(role);
    await dependencies.roles.assign(userId, role.id);
    await dependencies.accountInvitations.save({
      id: dependencies.ids.next(),
      tenantId: tenant.id,
      userId,
      tokenHash: await invitationTokenHash(token),
      expiresAt: new Date(
        Date.parse(now()) + 72 * 60 * 60 * 1000,
      ).toISOString(),
      usedAt: null,
    });
    await dependencies.auditLogs.save({
      tenantId: tenant.id,
      userId: a.identity.user.id,
      action: "admin.tenant.owner.create",
      detail: auditDetail("user", userId, null),
      occurredAt: now(),
    });
    await dependencies.auditLogs.save({
      tenantId: tenant.id,
      userId: a.identity.user.id,
      action: "user.create",
      detail: auditDetail("user", userId, null),
      occurredAt: now(),
    });
    return c.json({ invitationUrl: `/invitations/${token}` }, 201);
  });
  app.all("/api/admin/tenants", async (c) => {
    const a = await auth(c.req.raw);
    if (a.response) return a.response;
    if (!a.identity.user.isSuperAdmin)
      return jsonError("FORBIDDEN", "SuperAdmin required", 403);
    if (c.req.method === "POST") {
      const input = await bodyOf(c.req.raw);
      const tenant = {
        id: dependencies.ids.next(),
        name: String(input.name ?? ""),
        suspended: false,
        monthlyAiCapUsdMicros: 50_000_000,
      };
      await dependencies.tenants.save(tenant);
      await dependencies.auditLogs.save({
        tenantId: tenant.id,
        userId: a.identity.user.id,
        action: "admin.tenant.create",
        detail: auditDetail("tenant", tenant.id, null),
        occurredAt: now(),
      });
      return c.json({ tenant }, 201);
    }
    return c.json({ tenants: await dependencies.tenants.list() });
  });
  return app;
};
