import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const tenant = {
  id: "role-assignment-tenant",
  name: "Role assignment tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};
const otherTenant = {
  id: "role-assignment-other-tenant",
  name: "Other tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};
const passwordHash = await testPasswordHasher.hashPassword("correct-password");

const createScenario = async (actor: "member" | "owner" | "super-admin") => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save(tenant);
  await dependencies.tenants.save(otherTenant);
  await dependencies.users.save({
    id: "role-actor",
    tenantId: tenant.id,
    email: "role-actor@example.invalid",
    displayName: "Role actor",
    passwordHash,
    isSuperAdmin: actor === "super-admin",
    suspended: false,
  });
  await dependencies.users.save({
    id: "role-target",
    tenantId: tenant.id,
    email: "role-target@example.invalid",
    displayName: "Role target",
    passwordHash: null,
    isSuperAdmin: false,
    suspended: false,
  });
  const actorRole = {
    id: "role-actor-role",
    tenantId: tenant.id,
    name: actor === "member" ? "Member" : "Owner",
    isOwner: actor === "owner",
    grants: [
      { code: "users.manage", dataSourceId: null },
      { code: "invitations.issue", dataSourceId: null },
    ],
  };
  const normalRole = {
    id: "role-normal",
    tenantId: tenant.id,
    name: "Normal",
    isOwner: false,
    grants: [],
  };
  const ownerRole = {
    id: "role-owner",
    tenantId: tenant.id,
    name: "Owner",
    isOwner: true,
    grants: [],
  };
  const foreignRole = {
    id: "role-foreign",
    tenantId: otherTenant.id,
    name: "Foreign",
    isOwner: false,
    grants: [],
  };
  await dependencies.roles.save(actorRole);
  await dependencies.roles.save(normalRole);
  await dependencies.roles.save(ownerRole);
  await dependencies.roles.save(foreignRole);
  await dependencies.roles.assign("role-actor", actorRole.id);
  return dependencies;
};

const actorCookie = async (
  dependencies: Awaited<ReturnType<typeof createScenario>>,
  actor: "member" | "owner" | "super-admin" = "member",
) => {
  const cookie = cookieFrom(
    await requestJson(createWorkerApp(dependencies), "/api/auth/login", {
      method: "POST",
      body: {
        email: "role-actor@example.invalid",
        password: "correct-password",
      },
    }),
  );
  return actor === "super-admin"
    ? `${cookie}; tenant_context=${tenant.id}`
    : cookie;
};

describe("role assignment tenant and ownership boundaries", () => {
  it.each([
    { endpoint: "user update", roleId: "role-foreign" },
    { endpoint: "invitation creation", roleId: "missing-role" },
  ])(
    "rejects a $endpoint when a requested role is outside the actor tenant",
    async ({ endpoint, roleId }) => {
      const dependencies = await createScenario("owner");
      const cookie = await actorCookie(dependencies);
      const usersBefore = JSON.stringify(dependencies.state.users);
      const assignmentsBefore = JSON.stringify(dependencies.roles.assignments);

      const response =
        endpoint === "user update"
          ? await requestJson(
              createWorkerApp(dependencies),
              "/api/users/role-target",
              {
                method: "PATCH",
                headers: { cookie },
                body: { roleIds: [roleId] },
              },
            )
          : await requestJson(
              createWorkerApp(dependencies),
              "/api/invitations",
              {
                method: "POST",
                headers: { cookie },
                body: {
                  email: "new-user@example.invalid",
                  name: "New user",
                  roleIds: [roleId],
                },
              },
            );

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
      expect(JSON.stringify(dependencies.state.users)).toBe(usersBefore);
      expect(JSON.stringify(dependencies.roles.assignments)).toBe(
        assignmentsBefore,
      );
      expect(dependencies.state.invitations).toHaveLength(0);
    },
  );

  it.each([
    { actor: "member" as const, roleId: "role-owner", expectedStatus: 403 },
    { actor: "owner" as const, roleId: "role-owner", expectedStatus: 201 },
    {
      actor: "super-admin" as const,
      roleId: "role-owner",
      expectedStatus: 201,
    },
    { actor: "member" as const, roleId: "role-normal", expectedStatus: 201 },
  ])(
    "enforces owner-role assignment for an invitation from a $actor actor",
    async ({ actor, roleId, expectedStatus }) => {
      const dependencies = await createScenario(actor);
      const cookie = await actorCookie(dependencies, actor);
      const response = await requestJson(
        createWorkerApp(dependencies),
        "/api/invitations",
        {
          method: "POST",
          headers: { cookie },
          body: {
            email: "invited-user@example.invalid",
            name: "Invited user",
            roleIds: [roleId],
          },
        },
      );

      expect(response.status).toBe(expectedStatus);
      if (expectedStatus >= 400) {
        expect(dependencies.state.invitations).toHaveLength(0);
      } else {
        const invitedUser = dependencies.state.users.find(
          (storedUser) => storedUser.email === "invited-user@example.invalid",
        );
        expect(invitedUser).toBeDefined();
        expect(dependencies.roles.assignments).toContainEqual({
          userId: invitedUser?.id,
          roleId,
        });
      }
    },
  );

  it.each([
    { actor: "member" as const, roleId: "role-owner", expectedStatus: 403 },
    { actor: "owner" as const, roleId: "role-owner", expectedStatus: 200 },
    {
      actor: "super-admin" as const,
      roleId: "role-owner",
      expectedStatus: 200,
    },
    { actor: "member" as const, roleId: "role-normal", expectedStatus: 200 },
  ])(
    "enforces owner-role assignment for a $actor actor and permits normal roles",
    async ({ actor, roleId, expectedStatus }) => {
      const dependencies = await createScenario(actor);
      const cookie = await actorCookie(dependencies, actor);
      const response = await requestJson(
        createWorkerApp(dependencies),
        "/api/users/role-target",
        {
          method: "PATCH",
          headers: { cookie },
          body: { roleIds: [roleId] },
        },
      );

      expect(response.status).toBe(expectedStatus);
      if (expectedStatus >= 400) {
        expect(dependencies.roles.assignments).not.toContainEqual({
          userId: "role-target",
          roleId,
        });
      } else {
        expect(dependencies.roles.assignments).toContainEqual({
          userId: "role-target",
          roleId,
        });
      }
    },
  );

  it.each([
    { endpoint: "user update", roleIds: ["role-normal", "missing-role"] },
    {
      endpoint: "invitation creation",
      roleIds: ["role-normal", "role-foreign"],
    },
  ])(
    "rejects a mixed valid and invalid role request without saving for $endpoint",
    async ({ endpoint, roleIds }) => {
      const dependencies = await createScenario("owner");
      const cookie = await actorCookie(dependencies);
      const usersBefore = JSON.stringify(dependencies.state.users);
      const assignmentsBefore = JSON.stringify(dependencies.roles.assignments);

      const response =
        endpoint === "user update"
          ? await requestJson(
              createWorkerApp(dependencies),
              "/api/users/role-target",
              {
                method: "PATCH",
                headers: { cookie },
                body: { roleIds },
              },
            )
          : await requestJson(
              createWorkerApp(dependencies),
              "/api/invitations",
              {
                method: "POST",
                headers: { cookie },
                body: {
                  email: "mixed-user@example.invalid",
                  name: "Mixed user",
                  roleIds,
                },
              },
            );

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
      expect(JSON.stringify(dependencies.state.users)).toBe(usersBefore);
      expect(JSON.stringify(dependencies.roles.assignments)).toBe(
        assignmentsBefore,
      );
      expect(dependencies.state.invitations).toHaveLength(0);
      expect(dependencies.roles.assignments).not.toContainEqual({
        userId: "role-target",
        roleId: "role-normal",
      });
    },
  );
});

describe("role assignment is limited to the actor's own grants", () => {
  const delegationRoles = [
    {
      id: "role-needs-roles-manage",
      name: "Role manager",
      grants: [{ code: "roles.manage", dataSourceId: null }],
    },
    {
      id: "role-needs-scoped-request",
      name: "Scoped request",
      grants: [{ code: "requests.create-and-view", dataSourceId: "source-1" }],
    },
  ];

  it.each([
    { endpoint: "user update", roleId: "role-needs-roles-manage" },
    { endpoint: "invitation creation", roleId: "role-needs-roles-manage" },
    { endpoint: "user update", roleId: "role-needs-scoped-request" },
    { endpoint: "invitation creation", roleId: "role-needs-scoped-request" },
  ])(
    "rejects a $endpoint that grants $roleId beyond the actor's grants",
    async ({ endpoint, roleId }) => {
      const dependencies = await createScenario("member");
      for (const role of delegationRoles)
        await dependencies.roles.save({
          ...role,
          tenantId: tenant.id,
          isOwner: false,
        });
      const cookie = await actorCookie(dependencies, "member");
      const usersBefore = JSON.stringify(dependencies.state.users);
      const assignmentsBefore = JSON.stringify(dependencies.roles.assignments);

      const response =
        endpoint === "user update"
          ? await requestJson(
              createWorkerApp(dependencies),
              "/api/users/role-target",
              {
                method: "PATCH",
                headers: { cookie },
                body: { roleIds: [roleId] },
              },
            )
          : await requestJson(
              createWorkerApp(dependencies),
              "/api/invitations",
              {
                method: "POST",
                headers: { cookie },
                body: {
                  email: "escalated-user@example.invalid",
                  name: "Escalated user",
                  roleIds: [roleId],
                },
              },
            );

      expect(response.status).toBe(403);
      expect(JSON.stringify(dependencies.state.users)).toBe(usersBefore);
      expect(JSON.stringify(dependencies.roles.assignments)).toBe(
        assignmentsBefore,
      );
      expect(dependencies.state.invitations).toHaveLength(0);
    },
  );

  it("allows an invitation with a role whose grants the actor already holds", async () => {
    const dependencies = await createScenario("member");
    await dependencies.roles.save({
      id: "role-delegable",
      tenantId: tenant.id,
      name: "Delegable",
      isOwner: false,
      grants: [{ code: "invitations.issue", dataSourceId: null }],
    });
    const cookie = await actorCookie(dependencies, "member");

    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/invitations",
      {
        method: "POST",
        headers: { cookie },
        body: {
          email: "delegable-user@example.invalid",
          name: "Delegable user",
          roleIds: ["role-delegable"],
        },
      },
    );

    expect(response.status).toBe(201);
    expect(dependencies.state.invitations).toHaveLength(1);
  });

  it("allows a super admin to invite a user with a role whose grants the super admin lacks", async () => {
    const dependencies = await createScenario("super-admin");
    for (const role of delegationRoles)
      await dependencies.roles.save({
        ...role,
        tenantId: tenant.id,
        isOwner: false,
      });
    const cookie = await actorCookie(dependencies, "super-admin");

    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/invitations",
      {
        method: "POST",
        headers: { cookie },
        body: {
          email: "super-admin-invitee@example.invalid",
          name: "Super admin invitee",
          roleIds: ["role-needs-roles-manage"],
        },
      },
    );

    expect(response.status).toBe(201);
    expect(dependencies.state.invitations).toHaveLength(1);
  });
});
