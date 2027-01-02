import { describe, expect, it } from "vitest";
import { invitationTokenHash } from "../domain/invitation/invitationTokenHash";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { sessionTokenHash } from "../domain/session/sessionTokenHash";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";
import worker, { dependencies as environmentDependencies } from "./index";

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const encodeJson = (value: unknown): string =>
  base64Url(new TextEncoder().encode(JSON.stringify(value)));
const signingKeys = await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
);
const jwks = {
  keys: [
    {
      ...(await crypto.subtle.exportKey("jwk", signingKeys.publicKey)),
      kid: "kid-1",
      alg: "RS256",
      use: "sig",
    },
  ],
};
const signIdToken = async (claims: Record<string, unknown>) => {
  const signingInput = `${encodeJson({ alg: "RS256", kid: "kid-1", typ: "JWT" })}.${encodeJson(claims)}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    signingKeys.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64Url(new Uint8Array(signature))}`;
};
const issuer = "https://issuer.example";
const clockEpochSeconds = Date.parse("2026-01-01T00:00:00.000Z") / 1000;

const tenant = {
  id: "tenant-1",
  name: "Tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 1_000_000,
};
const loginPassword = "password";
const owner = {
  id: "owner-1",
  tenantId: tenant.id,
  email: "owner@example.invalid",
  displayName: "Owner",
  passwordHash: "",
  isSuperAdmin: false,
  suspended: false,
};
const permissionedRole = {
  id: "role-owner",
  tenantId: tenant.id,
  name: "Owner",
  grants: [{ code: "tenant-settings.manage", dataSourceId: null }],
};
const prepared = async () => {
  const dependencies = createInMemoryDependencies();
  owner.passwordHash = await testPasswordHasher.hashPassword(loginPassword);
  await dependencies.tenants.save(tenant);
  await dependencies.users.save(owner);
  await dependencies.roles.save(permissionedRole);
  await dependencies.roles.assign(owner.id, permissionedRole.id);
  return dependencies;
};
const loggedIn = async (dependencies: Awaited<ReturnType<typeof prepared>>) => {
  const response = await requestJson(
    createWorkerApp(dependencies),
    "/api/auth/login",
    { method: "POST", body: { email: owner.email, password: loginPassword } },
  );
  return cookieFrom(response);
};
const bindingCookieFrom = (response: Response): string =>
  /sso_binding=([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1] ??
  "";
const signInThroughCallback = async (
  dependencies: Awaited<ReturnType<typeof prepared>>,
  callbackBrowser: { bindingCookie?: string | null } = {},
) => {
  await dependencies.identityProviders.save({
    tenantId: tenant.id,
    issuer,
    clientId: "client-1",
    clientSecretCiphertext: "cipher:plain-secret",
    clientSecretIv: "iv",
    enforceSso: false,
    updatedAt: "now",
  });
  dependencies.oidc.discovery = {
    issuer,
    authorizationEndpoint: `${issuer}/auth`,
    tokenEndpoint: `${issuer}/token`,
    jwksUri: `${issuer}/jwks`,
  };
  dependencies.oidc.jwks = jwks;
  const app = createWorkerApp(dependencies);
  const start = await requestJson(app, `/api/sso/${tenant.id}/start`);
  const state = new URL(start.headers.get("location") ?? "").searchParams.get(
    "state",
  );
  const nonce = dependencies.state.ssoAttempts[0]?.nonce;
  if (!state || !nonce) throw new Error("SSO start did not record an attempt");
  dependencies.oidc.token = {
    idToken: await signIdToken({
      iss: issuer,
      aud: "client-1",
      nonce,
      exp: clockEpochSeconds + 300,
      email: owner.email,
      email_verified: true,
    }),
  };
  const bindingCookie =
    callbackBrowser.bindingCookie === undefined
      ? `sso_binding=${bindingCookieFrom(start)}`
      : callbackBrowser.bindingCookie;
  return requestJson(
    app,
    `/api/sso/callback?code=code&state=${encodeURIComponent(state)}`,
    bindingCookie === null ? {} : { headers: { cookie: bindingCookie } },
  );
};
describe("SSO worker routes", () => {
  it("redirects SSO start or reports its configured failures", async () => {
    const cases = [
      { configured: false, status: 404, error: "sso_not_configured" },
      {
        configured: true,
        reachable: false,
        status: 503,
        error: "issuer_unreachable",
      },
    ] as const;
    for (const testCase of cases) {
      const dependencies = await prepared();
      if (testCase.configured)
        await dependencies.identityProviders.save({
          tenantId: tenant.id,
          issuer: "https://issuer.example",
          clientId: "client-1",
          clientSecretCiphertext: "cipher",
          clientSecretIv: "iv",
          enforceSso: false,
          updatedAt: "now",
        });
      dependencies.oidc.discovery =
        testCase.reachable === false
          ? null
          : {
              issuer: "https://issuer.example",
              authorizationEndpoint: "https://issuer.example/auth",
              tokenEndpoint: "https://issuer.example/token",
              jwksUri: "https://issuer.example/jwks",
            };
      const response = await requestJson(
        createWorkerApp(dependencies),
        `/api/sso/${tenant.id}/start`,
      );
      expect(response.status).toBe(testCase.status);
      if (response.status !== 302)
        await expect(response.json()).resolves.toEqual({
          error: testCase.error,
        });
    }
  });
  it("returns safe SSO settings and enforces settings permission", async () => {
    const dependencies = await prepared();
    const app = createWorkerApp(dependencies);
    await expect((await requestJson(app, "/api/tenant/sso")).status).toBe(401);
    const cookie = await loggedIn(dependencies);
    const configured = await requestJson(app, "/api/tenant/sso", {
      headers: { cookie },
    });
    expect(configured.status).toBe(200);
    await dependencies.identityProviders.save({
      tenantId: tenant.id,
      issuer: "https://issuer.example",
      clientId: "client-1",
      clientSecretCiphertext: "cipher",
      clientSecretIv: "iv",
      enforceSso: true,
      updatedAt: "now",
    });
    const response = await requestJson(app, "/api/tenant/sso", {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    const body = await response.json<Record<string, unknown>>();
    expect(body).toEqual({
      configured: true,
      issuer: "https://issuer.example",
      clientId: "client-1",
      enforceSso: true,
    });
    expect(JSON.stringify(body)).not.toContain("cipher");
  });
  it("saves tenant settings through PUT and never returns the secret", async () => {
    const dependencies = await prepared();
    dependencies.oidc.discovery = {
      issuer: "https://issuer.example",
      authorizationEndpoint: "https://issuer.example/authorize",
      tokenEndpoint: "https://issuer.example/token",
      jwksUri: "https://issuer.example/jwks",
    };
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/tenant/sso",
      {
        method: "PUT",
        headers: { cookie },
        body: {
          issuer: "https://issuer.example",
          clientId: "client-1",
          clientSecret: "plain-secret",
          enforceSso: true,
        },
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(JSON.stringify(dependencies.state.auditLogs)).not.toContain(
      "plain-secret",
    );
  });
  it("blocks password login for an SSO-only tenant", async () => {
    const dependencies = await prepared();
    await dependencies.identityProviders.save({
      tenantId: tenant.id,
      issuer: "https://issuer.example",
      clientId: "client-1",
      clientSecretCiphertext: "cipher",
      clientSecretIv: "iv",
      enforceSso: true,
      updatedAt: "now",
    });
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/auth/login",
      { method: "POST", body: { email: owner.email, password: "password" } },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "sso_required" });
    expect(dependencies.state.sessions).toEqual([]);
  });
  it("refuses an invitation accept with a password for an SSO-only tenant, without setting the password or issuing a session", async () => {
    const dependencies = await prepared();
    const invitee = {
      id: "invitee-1",
      tenantId: tenant.id,
      email: "invitee@example.invalid",
      displayName: "Invitee",
      passwordHash: null,
      isSuperAdmin: false,
      suspended: false,
    };
    await dependencies.users.save(invitee);
    await dependencies.accountInvitations.save({
      id: "invitation-1",
      tenantId: tenant.id,
      userId: invitee.id,
      tokenHash: await invitationTokenHash("invite-token"),
      expiresAt: "2099-01-01T00:00:00.000Z",
      usedAt: null,
    });
    await dependencies.identityProviders.save({
      tenantId: tenant.id,
      issuer,
      clientId: "client-1",
      clientSecretCiphertext: "cipher",
      clientSecretIv: "iv",
      enforceSso: true,
      updatedAt: "now",
    });
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/invitations/invite-token/accept",
      { method: "POST", body: { password: "new-password" } },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "sso_required" });
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(
      (await dependencies.users.findById(invitee.id))?.passwordHash,
    ).toBeNull();
    expect(dependencies.state.sessions).toEqual([]);
  });
  it("redirects callback failures to the login page with the failure reason", async () => {
    const dependencies = await prepared();
    const app = createWorkerApp(dependencies);
    const missing = await requestJson(app, "/api/sso/callback");
    expect(missing.status).toBe(302);
    expect(missing.headers.get("location")).toBe(
      "/login?sso_error=unknown_state",
    );
    const failed = await requestJson(
      app,
      "/api/sso/callback?code=code&state=state",
    );
    expect(failed.status).toBe(302);
    expect(failed.headers.get("location")).toContain("/login?sso_error=");
  });
  it("redirects to the root page and sets a session cookie after a successful callback", async () => {
    const dependencies = await prepared();
    const callback = await signInThroughCallback(dependencies);
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe("/");
    expect(callback.headers.get("set-cookie")).toMatch(
      /^session=[^;]+; HttpOnly; Secure; SameSite=Lax; Path=\/$/,
    );
  });
  it("sets an HttpOnly binding cookie on SSO start", async () => {
    const dependencies = await prepared();
    await dependencies.identityProviders.save({
      tenantId: tenant.id,
      issuer,
      clientId: "client-1",
      clientSecretCiphertext: "cipher:plain-secret",
      clientSecretIv: "iv",
      enforceSso: false,
      updatedAt: "now",
    });
    dependencies.oidc.discovery = {
      issuer,
      authorizationEndpoint: `${issuer}/auth`,
      tokenEndpoint: `${issuer}/token`,
      jwksUri: `${issuer}/jwks`,
    };
    const start = await requestJson(
      createWorkerApp(dependencies),
      `/api/sso/${tenant.id}/start`,
    );
    expect(start.status).toBe(302);
    expect(start.headers.get("set-cookie")).toMatch(
      /^sso_binding=[^;]+; HttpOnly; Secure; SameSite=Lax; Path=\/api\/sso; Max-Age=600$/,
    );
  });
  it("rejects a callback from a browser without the binding cookie of the start that created its state", async () => {
    for (const bindingCookie of [null, "sso_binding=attacker-value"]) {
      const dependencies = await prepared();
      const callback = await signInThroughCallback(dependencies, {
        bindingCookie,
      });
      expect(callback.status).toBe(302);
      expect(callback.headers.get("location")).toBe(
        "/login?sso_error=binding_mismatch",
      );
      expect(callback.headers.get("set-cookie")).toBeNull();
    }
  });
  it("lets the SSO session cookie reach an Owner-only route, stored under the password-login token hash", async () => {
    const dependencies = await prepared();
    const callback = await signInThroughCallback(dependencies);
    const cookie = cookieFrom(callback);
    const token = cookie.slice("session=".length);
    await expect(
      dependencies.sessions.findUserIdByTokenHash(
        await sessionTokenHash(token),
      ),
    ).resolves.toBe(owner.id);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/tenant/sso",
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
  });
  it("answers 503 only on SSO routes when the encryption key is not 32 bytes, and keeps other routes answering", async () => {
    const validKey = base64Url(new Uint8Array(32).fill(7));
    const cases = [
      {
        name: "16-byte key",
        key: base64Url(new Uint8Array(16).fill(7)),
      },
      {
        name: "33-byte key",
        key: base64Url(new Uint8Array(33).fill(7)),
      },
    ] as const;
    for (const testCase of cases) {
      const env = (key: string) => ({
        DB: {},
        AI: {},
        FILES: {},
        SSO_SECRET_ENCRYPTION_KEY: key,
      });
      const ssoResponse = await worker.fetch(
        new Request("https://worker.example/api/sso/tenant-1/start"),
        env(testCase.key) as unknown as Parameters<typeof worker.fetch>[1],
      );
      expect(ssoResponse.status, testCase.name).toBe(503);
      expect(await ssoResponse.json(), testCase.name).toEqual({
        error: "sso_not_configured_on_server",
      });
      const tenantRequest = () =>
        new Request("https://worker.example/api/tenant");
      const tenantResponse = await worker.fetch(
        tenantRequest(),
        env(testCase.key) as unknown as Parameters<typeof worker.fetch>[1],
      );
      const tenantReference = await worker.fetch(
        tenantRequest(),
        env(validKey) as unknown as Parameters<typeof worker.fetch>[1],
      );
      expect(tenantResponse.status, testCase.name).toBe(tenantReference.status);
      expect(tenantResponse.status, testCase.name).not.toBe(503);
    }
  });
  it("builds worker dependencies for a 32-byte key in standard or base64url encoding", () => {
    const bytes = new Uint8Array(32).fill(0xfb);
    const standard = btoa(String.fromCharCode(...bytes));
    const cases = [
      { encoding: "standard base64 with padding", key: standard },
      { encoding: "base64url", key: base64Url(bytes) },
    ] as const;
    for (const testCase of cases) {
      expect(() =>
        environmentDependencies({
          DB: {},
          AI: {},
          FILES: {},
          SSO_SECRET_ENCRYPTION_KEY: testCase.key,
        } as unknown as Parameters<typeof environmentDependencies>[0]),
      ).not.toThrow();
    }
  });
});
