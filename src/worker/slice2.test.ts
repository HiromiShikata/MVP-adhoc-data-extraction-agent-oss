import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const tenant = {
  id: "tenant-slice2",
  name: "Slice 2 tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};
const owner = {
  id: "slice2-owner",
  tenantId: tenant.id,
  email: "slice2-owner@example.invalid",
  displayName: "Slice 2 Owner",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
};
const sharedPasswordHash = await testPasswordHasher.hashPassword("password");
const sharedUserPasswordHash =
  await testPasswordHasher.hashPassword("user-password");
const allPermissions = [
  "users.manage",
  "roles.manage",
  "invitations.issue",
  "tenant-settings.manage",
  "audit-logs.view",
  "data-sources.manage",
];

const setup = async () => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save(tenant);
  await dependencies.users.save({
    ...owner,
    passwordHash: sharedPasswordHash,
  });
  await dependencies.roles.save({
    id: "slice2-owner-role",
    tenantId: tenant.id,
    name: "Owner",
    grants: allPermissions.map((code) => ({ code, dataSourceId: null })),
  });
  await dependencies.roles.assign(owner.id, "slice2-owner-role");
  const cookie = cookieFrom(
    await requestJson(createWorkerApp(dependencies), "/api/auth/login", {
      method: "POST",
      body: { email: owner.email, password: "password" },
    }),
  );
  return { dependencies, cookie, app: createWorkerApp(dependencies) };
};

describe("slice 2 administration API", () => {
  it("lists users, disables a user, and ends that user's session", async () => {
    const { app, cookie, dependencies } = await setup();
    const user = {
      id: "slice2-user",
      tenantId: tenant.id,
      email: "slice2-user@example.invalid",
      displayName: "User",
      passwordHash: sharedUserPasswordHash,
      isSuperAdmin: false,
      suspended: false,
    };
    await dependencies.users.save(user);
    const userCookie = cookieFrom(
      await requestJson(app, "/api/auth/login", {
        method: "POST",
        body: { email: user.email, password: "user-password" },
      }),
    );
    expect(
      (await requestJson(app, "/api/users", { headers: { cookie } })).status,
    ).toBe(200);
    expect(
      (
        await requestJson(app, `/api/users/${user.id}`, {
          method: "PATCH",
          headers: { cookie },
          body: { disabled: true },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await requestJson(app, "/api/auth/me", {
          headers: { cookie: userCookie },
        })
      ).status,
    ).toBe(401);
  });

  it("supports role creation and rejects a grant the actor does not possess", async () => {
    const { app, cookie, dependencies } = await setup();
    const response = await requestJson(app, "/api/roles", {
      method: "POST",
      headers: { cookie },
      body: {
        name: "Analyst",
        grants: [{ code: "users.manage", dataSourceId: null }],
      },
    });
    expect(response.status).toBe(201);
    expect((await response.json<{ role: { name: string } }>()).role.name).toBe(
      "Analyst",
    );
    await dependencies.roles.save({
      id: "limited",
      tenantId: tenant.id,
      name: "Limited",
      grants: [],
    });
    const limitedUser = {
      ...owner,
      id: "slice2-limited-user",
      email: "slice2-limited-user@example.invalid",
      passwordHash: sharedPasswordHash,
    };
    await dependencies.users.save(limitedUser);
    await dependencies.roles.assign(limitedUser.id, "limited");
    const limitedCookie = cookieFrom(
      await requestJson(app, "/api/auth/login", {
        method: "POST",
        body: { email: limitedUser.email, password: "password" },
      }),
    );
    const forbidden = await requestJson(app, "/api/roles", {
      method: "POST",
      headers: { cookie: limitedCookie },
      body: {
        name: "Invalid",
        grants: [{ code: "audit-logs.view", dataSourceId: null }],
      },
    });
    expect(forbidden.status).toBe(403);
  });

  it("lists and issues invitations, and exposes tenant settings", async () => {
    const { app, cookie } = await setup();
    expect(
      (await requestJson(app, "/api/invitations", { headers: { cookie } }))
        .status,
    ).toBe(200);
    const issued = await requestJson(app, "/api/invitations", {
      method: "POST",
      headers: { cookie },
      body: { email: "invited@example.invalid", name: "Invited", roleIds: [] },
    });
    expect(issued.status).toBe(201);
    expect(
      (await issued.json<{ invitationUrl: string }>()).invitationUrl,
    ).toContain("/invitations/");
    const settings = await requestJson(app, "/api/tenant/settings", {
      headers: { cookie },
    });
    expect(settings.status).toBe(200);
    const patched = await requestJson(app, "/api/tenant/settings", {
      method: "PATCH",
      headers: { cookie },
      body: {
        name: "Renamed",
        notifyEmail: "notify@example.invalid",
        showCitations: false,
        monthlyAiCapUsd: 12,
        blankRatioThreshold: 0.3,
      },
    });
    expect(patched.status).toBe(200);
  });

  it("enforces source-scoped grants and records audit log entries", async () => {
    const { app, cookie, dependencies } = await setup();
    await dependencies.dataSources.save({
      id: "source-a",
      tenantId: tenant.id,
      name: "A",
      sourceUrl: "https://www.example-brand.test/a/",
      stopped: false,
    });
    const response = await requestJson(app, "/api/sources/source-a", {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    const logs = await requestJson(app, "/api/audit-logs", {
      headers: { cookie },
    });
    expect(logs.status).toBe(200);
    expect((await logs.json<{ logs: { action: string }[] }>()).logs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: expect.any(String) }),
      ]),
    );
  });

  it("does not allow an Owner to use the SuperAdmin API", async () => {
    const { app, cookie } = await setup();
    expect(
      (await requestJson(app, "/api/admin/tenants", { headers: { cookie } }))
        .status,
    ).toBe(403);
  });
});

describe("tenant context for a SuperAdmin without a tenant", () => {
  it("returns 403 TENANT_CONTEXT_REQUIRED when a SuperAdmin calls a tenant route before entering a tenant", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.users.save({
      ...owner,
      id: "slice2-superadmin",
      tenantId: null,
      email: "slice2-superadmin@example.invalid",
      passwordHash: sharedPasswordHash,
      isSuperAdmin: true,
    });
    const app = createWorkerApp(dependencies);
    const cookie = cookieFrom(
      await requestJson(app, "/api/auth/login", {
        method: "POST",
        body: {
          email: "slice2-superadmin@example.invalid",
          password: "password",
        },
      }),
    );
    const response = await requestJson(app, "/api/sources", {
      headers: { cookie },
    });
    expect(response.status).toBe(403);
    expect(
      (await response.json<{ error: { code: string } }>()).error.code,
    ).toBe("TENANT_CONTEXT_REQUIRED");
  });
});
