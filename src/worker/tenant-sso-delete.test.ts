import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const tenant = {
  id: "tenant-1",
  name: "Tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 1_000_000,
};
const otherTenant = {
  id: "tenant-2",
  name: "Other tenant",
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
const member = {
  id: "member-1",
  tenantId: tenant.id,
  email: "member@example.invalid",
  displayName: "Member",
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
const storedProvider = {
  tenantId: tenant.id,
  issuer: "https://issuer.example",
  clientId: "client-1",
  clientSecretCiphertext: "cipher-stored-value",
  clientSecretIv: "iv-stored-value",
  enforceSso: false,
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const passwordHash = await testPasswordHasher.hashPassword(loginPassword);
const prepared = async () => {
  const dependencies = createInMemoryDependencies();
  owner.passwordHash = passwordHash;
  member.passwordHash = passwordHash;
  await dependencies.tenants.save(tenant);
  await dependencies.tenants.save(otherTenant);
  await dependencies.users.save(owner);
  await dependencies.users.save(member);
  await dependencies.roles.save(permissionedRole);
  await dependencies.roles.assign(owner.id, permissionedRole.id);
  return dependencies;
};
const loggedIn = async (
  dependencies: Awaited<ReturnType<typeof prepared>>,
  user: { email: string },
) => {
  const response = await requestJson(
    createWorkerApp(dependencies),
    "/api/auth/login",
    { method: "POST", body: { email: user.email, password: loginPassword } },
  );
  return cookieFrom(response);
};

describe("DELETE /api/tenant/sso", () => {
  it("deletes a configured provider, reports it unconfigured afterwards, and audits the owner's deletion", async () => {
    const dependencies = await prepared();
    await dependencies.identityProviders.save(storedProvider);
    const app = createWorkerApp(dependencies);
    const cookie = await loggedIn(dependencies, owner);
    const response = await requestJson(app, "/api/tenant/sso", {
      method: "DELETE",
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const after = await requestJson(app, "/api/tenant/sso", {
      headers: { cookie },
    });
    expect(after.status).toBe(200);
    expect(await after.json()).toEqual({ configured: false });
    const deletions = dependencies.state.auditLogs.filter(
      (record) => record.action === "tenant.sso.delete",
    );
    expect(deletions).toEqual([
      expect.objectContaining({
        action: "tenant.sso.delete",
        tenantId: tenant.id,
        userId: owner.id,
      }),
    ]);
  });
  it("answers ok for a tenant that has no SSO configuration", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies, owner);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/tenant/sso",
      { method: "DELETE", headers: { cookie } },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
  it("refuses a user without tenant-settings.manage and leaves the stored provider unchanged", async () => {
    const dependencies = await prepared();
    await dependencies.identityProviders.save(storedProvider);
    const cookie = await loggedIn(dependencies, member);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/tenant/sso",
      { method: "DELETE", headers: { cookie } },
    );
    expect(response.status).toBe(403);
    await expect(
      dependencies.identityProviders.findByTenantId(tenant.id),
    ).resolves.toEqual(storedProvider);
    expect(
      dependencies.state.auditLogs.filter(
        (record) => record.action === "tenant.sso.delete",
      ),
    ).toEqual([]);
  });
  it("answers 401 without a session and leaves the stored provider unchanged", async () => {
    const dependencies = await prepared();
    await dependencies.identityProviders.save(storedProvider);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/tenant/sso",
      { method: "DELETE" },
    );
    expect(response.status).toBe(401);
    await expect(
      dependencies.identityProviders.findByTenantId(tenant.id),
    ).resolves.toEqual(storedProvider);
  });
  it("returns no secret material in the response body", async () => {
    const dependencies = await prepared();
    await dependencies.identityProviders.save(storedProvider);
    const cookie = await loggedIn(dependencies, owner);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/tenant/sso",
      { method: "DELETE", headers: { cookie } },
    );
    const text = await response.text();
    expect(text).toBe(JSON.stringify({ ok: true }));
    expect(text).not.toContain("cipher-stored-value");
    expect(text).not.toContain("iv-stored-value");
  });
  it("deletes only the owner's tenant provider and leaves another tenant's provider unchanged", async () => {
    const dependencies = await prepared();
    const otherProvider = {
      ...storedProvider,
      tenantId: otherTenant.id,
      issuer: "https://issuer-other.example",
      clientId: "client-other",
    };
    await dependencies.identityProviders.save(storedProvider);
    await dependencies.identityProviders.save(otherProvider);
    const cookie = await loggedIn(dependencies, owner);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/tenant/sso",
      { method: "DELETE", headers: { cookie } },
    );
    expect(response.status).toBe(200);
    await expect(
      dependencies.identityProviders.findByTenantId(tenant.id),
    ).resolves.toBeNull();
    await expect(
      dependencies.identityProviders.findByTenantId(otherTenant.id),
    ).resolves.toEqual(otherProvider);
  });
  it("answers 503 on the route when the SSO encryption key is unusable, for a logged-in owner", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies, owner);
    const response = await requestJson(
      createWorkerApp({ ...dependencies, secretCipher: undefined }),
      "/api/tenant/sso",
      { method: "DELETE", headers: { cookie } },
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "sso_not_configured_on_server",
    });
  });
});
