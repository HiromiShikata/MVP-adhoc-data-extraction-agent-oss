import { describe, expect, it, vi } from "vitest";
import { invitationTokenHash } from "../domain/invitation/invitationTokenHash";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const tenant = {
  id: "security-tenant",
  name: "Security tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};
const owner = {
  id: "security-owner",
  tenantId: tenant.id,
  email: "security-owner@example.invalid",
  displayName: "Owner",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
};
const passwordHash = await testPasswordHasher.hashPassword("correct-password");

const prepared = async () => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save(tenant);
  await dependencies.users.save({ ...owner, passwordHash });
  await dependencies.users.save({
    id: "security-user",
    tenantId: tenant.id,
    email: "security-user@example.invalid",
    displayName: "User",
    passwordHash,
    isSuperAdmin: false,
    suspended: false,
  });
  await dependencies.roles.save({
    id: "security-owner-role",
    tenantId: tenant.id,
    name: "Owner",
    grants: [{ code: "users.manage", dataSourceId: null }],
  });
  await dependencies.roles.assign(owner.id, "security-owner-role");
  return dependencies;
};

const loggedIn = async (
  dependencies: Awaited<ReturnType<typeof prepared>>,
  app = createWorkerApp(dependencies),
) =>
  cookieFrom(
    await requestJson(app, "/api/auth/login", {
      method: "POST",
      body: { email: owner.email, password: "correct-password" },
    }),
  );

const sessionCookieValue = (cookie: string) => cookie.slice("session=".length);

describe("worker authentication and user data security", () => {
  it("does not record an operator error for an unauthenticated 4xx response", async () => {
    const dependencies = await prepared();

    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/users",
    );

    expect(response.status).toBe(401);
    expect(dependencies.operatorErrorRecords.records).toHaveLength(0);
  });

  it("records an operator error for an authenticated 4xx response", async () => {
    const dependencies = await prepared();
    const app = createWorkerApp(dependencies);
    const cookie = await loggedIn(dependencies, app);

    const response = await requestJson(app, "/api/users/security-user", {
      method: "PATCH",
      headers: { cookie },
      body: { roleIds: ["missing-role"] },
    });

    expect(response.status).toBe(403);
    expect(dependencies.operatorErrorRecords.records).toHaveLength(1);
  });

  it("returns users without password hashes to a user manager", async () => {
    const dependencies = await prepared();
    const app = createWorkerApp(dependencies);
    const cookie = await loggedIn(dependencies, app);

    const response = await requestJson(app, "/api/users", {
      headers: { cookie },
    });
    const body = await response.json<{
      users: Record<string, unknown>[];
    }>();

    expect(response.status).toBe(200);
    expect(body.users.length).toBeGreaterThan(0);
    expect(body.users).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: expect.any(String),
          email: expect.any(String),
        }),
      ]),
    );
    expect(
      body.users.every((user) => !Object.hasOwn(user, "passwordHash")),
    ).toBe(true);
  });

  it("revokes a logged-in session across a fresh app module", async () => {
    const dependencies = await prepared();
    const app = createWorkerApp(dependencies);
    const cookie = await loggedIn(dependencies, app);
    dependencies.state.sessions.push({
      tokenHash: sessionCookieValue(cookie),
      userId: owner.id,
      expiresAt: "2027-01-01T00:00:00.000Z",
    });

    const logout = await requestJson(app, "/api/auth/logout", {
      method: "POST",
      headers: { cookie },
    });
    expect(logout.status).toBe(204);

    vi.resetModules();
    const { createWorkerApp: createFreshWorkerApp } = await import("./app");
    const freshApp = createFreshWorkerApp(dependencies);
    const me = await requestJson(freshApp, "/api/auth/me", {
      headers: { cookie },
    });
    expect(me.status).toBe(401);
  });

  it("stops authenticating a session after twelve hours", async () => {
    const fixedTime = new Date("2026-01-01T00:00:00.000Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedTime);
    try {
      const dependencies = await prepared();
      dependencies.clock = { now: () => new Date().toISOString() };
      const app = createWorkerApp(dependencies);
      const cookie = await loggedIn(dependencies, app);

      vi.setSystemTime(
        new Date(fixedTime.getTime() + 11 * 60 * 60 * 1000 + 59 * 60 * 1000),
      );
      expect(
        (await requestJson(app, "/api/auth/me", { headers: { cookie } }))
          .status,
      ).toBe(200);
      vi.setSystemTime(
        new Date(fixedTime.getTime() + 12 * 60 * 60 * 1000 + 1000),
      );
      expect(
        (await requestJson(app, "/api/auth/me", { headers: { cookie } }))
          .status,
      ).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });

  it("omits password hashes from the user returned by a user update", async () => {
    const dependencies = await prepared();
    const app = createWorkerApp(dependencies);
    const cookie = await loggedIn(dependencies, app);

    const response = await requestJson(app, "/api/users/security-user", {
      method: "PATCH",
      headers: { cookie },
      body: { disabled: false },
    });
    const body = await response.json<{ user: Record<string, unknown> }>();

    expect(response.status).toBe(200);
    expect(body.user.email).toBe("security-user@example.invalid");
    expect(Object.hasOwn(body.user, "passwordHash")).toBe(false);
  });

  it("omits password hashes from the user returned by login", async () => {
    const dependencies = await prepared();
    const app = createWorkerApp(dependencies);

    const response = await requestJson(app, "/api/auth/login", {
      method: "POST",
      body: { email: owner.email, password: "correct-password" },
    });
    const body = await response.json<{ user: Record<string, unknown> }>();

    expect(response.status).toBe(200);
    expect(body.user.email).toBe(owner.email);
    expect(Object.hasOwn(body.user, "passwordHash")).toBe(false);
  });

  it("omits password hashes from the user returned by invitation acceptance", async () => {
    const dependencies = await prepared();
    await dependencies.users.save({
      id: "security-invitee",
      tenantId: tenant.id,
      email: "security-invitee@example.invalid",
      displayName: "Invitee",
      passwordHash: null,
      isSuperAdmin: false,
      suspended: false,
    });
    await dependencies.accountInvitations.save({
      id: "security-invitation",
      tenantId: tenant.id,
      userId: "security-invitee",
      tokenHash: await invitationTokenHash("security-invitation-token"),
      expiresAt: "2027-01-02T00:00:00.000Z",
      usedAt: null,
    });

    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/invitations/security-invitation-token/accept",
      { method: "POST", body: { password: "new-password" } },
    );
    const body = await response.json<{ user: Record<string, unknown> }>();

    expect(response.status).toBe(201);
    expect(body.user.email).toBe("security-invitee@example.invalid");
    expect(Object.hasOwn(body.user, "passwordHash")).toBe(false);
  });
});
