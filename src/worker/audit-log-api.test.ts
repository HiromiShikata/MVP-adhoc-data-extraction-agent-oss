import { describe, expect, it } from "vitest";
import { invitationTokenHash } from "../domain/invitation/invitationTokenHash";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const tenant = {
  id: "audit-tenant",
  name: "Audit tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
};
const owner = {
  id: "audit-owner",
  tenantId: tenant.id,
  email: "audit-owner@example.invalid",
  displayName: "Audit owner",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
};
const permissions = [
  "data-sources.manage",
  "roles.manage",
  "invitations.issue",
  "rules-and-terms.manage",
  "audit-logs.view",
];

const prepareOwner = async () => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save(tenant);
  await dependencies.users.save({
    ...owner,
    passwordHash: await testPasswordHasher.hashPassword("password"),
  });
  await dependencies.roles.save({
    id: "audit-owner-role",
    tenantId: tenant.id,
    name: "Owner",
    grants: permissions.map((code) => ({ code, dataSourceId: null })),
  });
  await dependencies.roles.assign(owner.id, "audit-owner-role");
  const app = createWorkerApp(dependencies);
  const login = await requestJson(app, "/api/auth/login", {
    method: "POST",
    body: { email: owner.email, password: "password" },
  });
  const cookie = cookieFrom(login);
  dependencies.state.auditLogs.length = 0;
  return { app, cookie, dependencies };
};

const detailOf = (record: { detail: string }) => JSON.parse(record.detail);

describe("audit writes", () => {
  it("records logout with a session target and no session token", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    const response = await requestJson(app, "/api/auth/logout", {
      method: "POST",
      headers: { cookie },
    });

    expect(response.status).toBe(204);
    expect(dependencies.state.auditLogs).toHaveLength(1);
    const record = dependencies.state.auditLogs[0];
    if (!record) throw new Error("logout audit log was not written");
    expect(record).toMatchObject({
      action: "auth.logout",
      tenantId: tenant.id,
      userId: owner.id,
    });
    expect(detailOf(record)).toEqual({
      targetType: "session",
      targetId: null,
      changes: null,
    });
    expect(record.detail).not.toContain(cookie.replace("session=", ""));
  });

  it("records source imports with the source tenant and caller", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    await dependencies.roles.save({
      id: "audit-import-role",
      tenantId: tenant.id,
      name: "Importer",
      grants: [{ code: "imports.run", dataSourceId: null }],
    });
    await dependencies.roles.assign(owner.id, "audit-import-role");
    await dependencies.dataSources.save({
      id: "audit-source",
      tenantId: tenant.id,
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    dependencies.importPage.fetchPage = async () =>
      `<script type="application/ld+json">{"@type":"ExerciseGym","name":"Store A"}</script>`;

    const response = await requestJson(
      app,
      "/api/sources/audit-source/imports",
      {
        method: "POST",
        headers: { cookie },
        body: { urls: ["https://www.example-brand.test/store-a/"] },
      },
    );

    expect(response.status).toBe(201);
    const records = dependencies.state.auditLogs.filter(
      ({ action }) => action === "source.import",
    );
    expect(records).toHaveLength(1);
    const record = records[0];
    if (!record) throw new Error("source import audit log was not written");
    expect(record).toMatchObject({
      tenantId: tenant.id,
      userId: owner.id,
      action: "source.import",
    });
    expect(detailOf(record)).toEqual({
      targetType: "data_source",
      targetId: "audit-source",
      changes: null,
    });
  });

  it.each([
    {
      kind: "term",
      existing: false,
      action: "term.create",
      body: { name: "new term", definition: "A new definition" },
      expectedTargetId: null,
      expectedChanges: null,
    },
    {
      kind: "term",
      existing: true,
      action: "term.update",
      body: { name: "existing term", definition: "An updated definition" },
      expectedTargetId: "existing-term",
      expectedChanges: {
        definition: {
          before: "An old definition",
          after: "An updated definition",
        },
      },
    },
    {
      kind: "rule",
      existing: false,
      action: "rule.create",
      body: { description: "A new rule" },
      expectedTargetId: null,
      expectedChanges: null,
    },
    {
      kind: "rule",
      existing: true,
      action: "rule.create",
      body: { description: "An updated rule" },
      expectedTargetId: null,
      expectedChanges: null,
    },
  ])(
    "records spot-support update and $action for a $kind ($existing existing)",
    async ({
      kind,
      existing,
      action,
      body,
      expectedTargetId,
      expectedChanges,
    }) => {
      const { app, cookie, dependencies } = await prepareOwner();
      await dependencies.roles.save({
        id: "audit-support-role",
        tenantId: tenant.id,
        name: "Support handler",
        grants: [{ code: "spot-support.handle", dataSourceId: null }],
      });
      await dependencies.roles.assign(owner.id, "audit-support-role");
      await dependencies.spotSupportRequests.save({
        id: "audit-support",
        tenantId: tenant.id,
        questionId: "audit-question",
        reason: "ambiguous",
        status: "open",
        createdAt: "2026-01-01T00:00:00.000Z",
      });
      if (kind === "term" && existing)
        await dependencies.terms.save({
          id: "existing-term",
          tenantId: tenant.id,
          name: "existing term",
          definition: "An old definition",
        });
      if (kind === "rule" && existing)
        await dependencies.rules.save({
          id: "existing-rule",
          tenantId: tenant.id,
          description: "An old rule",
        });
      const response = await requestJson(
        app,
        "/api/spot-support-requests/audit-support",
        {
          method: "PATCH",
          headers: { cookie },
          body: {
            resolution: "Resolved",
            terms: kind === "term" ? [body] : [],
            rules: kind === "rule" ? [body] : [],
          },
        },
      );

      expect(response.status).toBe(200);
      const updateRecord = dependencies.state.auditLogs.find(
        ({ action: recordAction }) => recordAction === "spot-support.update",
      );
      if (!updateRecord)
        throw new Error("spot-support update audit log was not written");
      expect(updateRecord).toMatchObject({
        tenantId: tenant.id,
        userId: owner.id,
        action: "spot-support.update",
      });
      expect(detailOf(updateRecord)).toEqual({
        targetType: "spot_support_request",
        targetId: "audit-support",
        changes: null,
      });
      expect(
        dependencies.state.auditLogs.filter(
          ({ action: recordAction }) => recordAction === action,
        ),
      ).toHaveLength(1);
      const creationRecord = dependencies.state.auditLogs.find(
        ({ action: recordAction }) => recordAction === action,
      );
      if (!creationRecord)
        throw new Error("term or rule audit log was not written");
      const newRecordId =
        kind === "term"
          ? dependencies.state.terms.find(({ name }) => name === body.name)?.id
          : dependencies.state.rules.find(
              ({ description }) => description === body.description,
            )?.id;
      const targetId = expectedTargetId ?? newRecordId;
      if (!targetId) throw new Error("term or rule record was not written");
      expect(detailOf(creationRecord)).toEqual({
        targetType: kind,
        targetId,
        changes: expectedChanges,
      });
      if (!expectedTargetId && existing)
        expect(targetId).not.toBe(
          kind === "term" ? "existing-term" : "existing-rule",
        );
    },
  );

  it("creates a new rule without overwriting the only existing rule", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    await dependencies.roles.save({
      id: "audit-support-role",
      tenantId: tenant.id,
      name: "Support handler",
      grants: [{ code: "spot-support.handle", dataSourceId: null }],
    });
    await dependencies.roles.assign(owner.id, "audit-support-role");
    await dependencies.spotSupportRequests.save({
      id: "audit-support",
      tenantId: tenant.id,
      questionId: "audit-question",
      reason: "ambiguous",
      status: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    await dependencies.rules.save({
      id: "existing-rule",
      tenantId: tenant.id,
      description: "Original rule",
    });

    const response = await requestJson(
      app,
      "/api/spot-support-requests/audit-support",
      {
        method: "PATCH",
        headers: { cookie },
        body: {
          resolution: "Resolved",
          terms: [],
          rules: [{ description: "New rule" }],
        },
      },
    );

    expect(response.status).toBe(200);
    expect(dependencies.state.rules).toEqual([
      {
        id: "existing-rule",
        tenantId: tenant.id,
        description: "Original rule",
      },
      expect.objectContaining({
        tenantId: tenant.id,
        description: "New rule",
      }),
    ]);
    const record = dependencies.state.auditLogs.find(
      ({ action }) => action === "rule.create",
    );
    expect(record).toBeDefined();
    if (!record) throw new Error("rule create audit log was not written");
    expect(detailOf(record)).toMatchObject({
      targetType: "rule",
      changes: null,
    });
    expect(detailOf(record).targetId).not.toBe("existing-rule");
  });

  it("creates a new term without overwriting the only existing term", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    await dependencies.roles.save({
      id: "audit-support-role",
      tenantId: tenant.id,
      name: "Support handler",
      grants: [{ code: "spot-support.handle", dataSourceId: null }],
    });
    await dependencies.roles.assign(owner.id, "audit-support-role");
    await dependencies.spotSupportRequests.save({
      id: "audit-support",
      tenantId: tenant.id,
      questionId: "audit-question",
      reason: "ambiguous",
      status: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    await dependencies.terms.save({
      id: "existing-term",
      tenantId: tenant.id,
      name: "Original term",
      definition: "Original definition",
    });

    const response = await requestJson(
      app,
      "/api/spot-support-requests/audit-support",
      {
        method: "PATCH",
        headers: { cookie },
        body: {
          resolution: "Resolved",
          terms: [{ name: "New term", definition: "New definition" }],
          rules: [],
        },
      },
    );

    expect(response.status).toBe(200);
    expect(dependencies.state.terms).toEqual([
      {
        id: "existing-term",
        tenantId: tenant.id,
        name: "Original term",
        definition: "Original definition",
      },
      expect.objectContaining({
        tenantId: tenant.id,
        name: "New term",
        definition: "New definition",
      }),
    ]);
    const record = dependencies.state.auditLogs.find(
      ({ action }) => action === "term.create",
    );
    expect(record).toBeDefined();
    if (!record) throw new Error("term create audit log was not written");
    expect(detailOf(record)).toMatchObject({
      targetType: "term",
      changes: null,
    });
    expect(detailOf(record).targetId).not.toBe("existing-term");
  });

  it("records a same-name term update with the existing term id", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    await dependencies.roles.save({
      id: "audit-support-role",
      tenantId: tenant.id,
      name: "Support handler",
      grants: [{ code: "spot-support.handle", dataSourceId: null }],
    });
    await dependencies.roles.assign(owner.id, "audit-support-role");
    await dependencies.spotSupportRequests.save({
      id: "audit-support",
      tenantId: tenant.id,
      questionId: "audit-question",
      reason: "ambiguous",
      status: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    await dependencies.terms.save({
      id: "existing-term",
      tenantId: tenant.id,
      name: "Shared term",
      definition: "Before",
    });

    const response = await requestJson(
      app,
      "/api/spot-support-requests/audit-support",
      {
        method: "PATCH",
        headers: { cookie },
        body: {
          resolution: "Resolved",
          terms: [{ name: "Shared term", definition: "After" }],
          rules: [],
        },
      },
    );

    expect(response.status).toBe(200);
    const sharedTerms = dependencies.state.terms.filter(
      ({ name }) => name === "Shared term",
    );
    expect(sharedTerms).toEqual([
      {
        id: "existing-term",
        tenantId: tenant.id,
        name: "Shared term",
        definition: "After",
      },
    ]);
    const updateRecords = dependencies.state.auditLogs.filter(
      ({ action }) => action === "term.update",
    );
    expect(updateRecords).toHaveLength(1);
    const updateRecord = updateRecords[0];
    if (!updateRecord) throw new Error("term update audit log was not written");
    expect(detailOf(updateRecord)).toEqual({
      targetType: "term",
      targetId: "existing-term",
      changes: { definition: { before: "Before", after: "After" } },
    });
    expect(
      dependencies.state.auditLogs.filter(
        ({ action }) => action === "term.create",
      ),
    ).toHaveLength(0);
  });

  it.each([
    {
      name: "changes roles",
      roleIds: ["audit-role-b", "audit-role-a"],
      changes: {
        before: ["audit-owner-role", "audit-role-a", "audit-users-role"],
        after: [
          "audit-owner-role",
          "audit-role-a",
          "audit-role-b",
          "audit-users-role",
        ],
      },
    },
    { name: "keeps unchanged roles", roleIds: ["audit-role-a"], changes: null },
  ])("records user.update when it $name", async ({ roleIds, changes }) => {
    const { app, cookie, dependencies } = await prepareOwner();
    await dependencies.roles.save({
      id: "audit-role-a",
      tenantId: tenant.id,
      name: "Role A",
      grants: [],
    });
    await dependencies.roles.save({
      id: "audit-role-b",
      tenantId: tenant.id,
      name: "Role B",
      grants: [],
    });
    await dependencies.roles.assign(owner.id, "audit-role-a");
    await dependencies.roles.save({
      id: "audit-users-role",
      tenantId: tenant.id,
      name: "Users manager",
      grants: [{ code: "users.manage", dataSourceId: null }],
    });
    await dependencies.roles.assign(owner.id, "audit-users-role");
    const response = await requestJson(app, `/api/users/${owner.id}`, {
      method: "PATCH",
      headers: { cookie },
      body: { roleIds },
    });

    expect(response.status).toBe(200);
    const record = dependencies.state.auditLogs.find(
      ({ action }) => action === "user.update",
    );
    expect(record).toBeDefined();
    if (!record) throw new Error("user update audit log was not written");
    expect(detailOf(record)).toEqual({
      targetType: "user",
      targetId: owner.id,
      changes: changes ? { roleIds: changes } : null,
    });
  });

  it("records a suspended change in user.update", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    await dependencies.roles.save({
      id: "audit-users-role",
      tenantId: tenant.id,
      name: "Users manager",
      grants: [{ code: "users.manage", dataSourceId: null }],
    });
    await dependencies.roles.assign(owner.id, "audit-users-role");

    const response = await requestJson(app, `/api/users/${owner.id}`, {
      method: "PATCH",
      headers: { cookie },
      body: { disabled: true },
    });

    expect(response.status).toBe(200);
    const record = dependencies.state.auditLogs.find(
      ({ action }) => action === "user.update",
    );
    expect(record).toBeDefined();
    if (!record) throw new Error("user update audit log was not written");
    expect(detailOf(record)).toEqual({
      targetType: "user",
      targetId: owner.id,
      changes: { suspended: { before: false, after: true } },
    });
  });

  it("records the stored and unioned role ids in user.update", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    const target = {
      id: "audit-target",
      tenantId: tenant.id,
      email: "audit-target@example.invalid",
      displayName: "Audit target",
      passwordHash: null,
      isSuperAdmin: false,
      suspended: false,
    };
    await dependencies.users.save(target);
    for (const [id, name] of [
      ["audit-role-a", "Role A"],
      ["audit-role-b", "Role B"],
      ["audit-role-c", "Role C"],
    ]) {
      await dependencies.roles.save({
        id,
        tenantId: tenant.id,
        name,
        grants: [],
      });
    }
    await dependencies.roles.assign(target.id, "audit-role-a");
    await dependencies.roles.assign(target.id, "audit-role-b");
    await dependencies.roles.save({
      id: "audit-users-role",
      tenantId: tenant.id,
      name: "Users manager",
      grants: [{ code: "users.manage", dataSourceId: null }],
    });
    await dependencies.roles.assign(owner.id, "audit-users-role");

    const response = await requestJson(app, `/api/users/${target.id}`, {
      method: "PATCH",
      headers: { cookie },
      body: { roleIds: ["audit-role-a", "audit-role-c"] },
    });

    expect(response.status).toBe(200);
    const record = dependencies.state.auditLogs.find(
      ({ action }) => action === "user.update",
    );
    expect(record).toBeDefined();
    if (!record) throw new Error("user update audit log was not written");
    expect(detailOf(record)).toEqual({
      targetType: "user",
      targetId: target.id,
      changes: {
        roleIds: {
          before: ["audit-role-a", "audit-role-b"],
          after: ["audit-role-a", "audit-role-b", "audit-role-c"],
        },
      },
    });
  });

  it("does not record role changes when an add-only assignment keeps roles equal", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    const target = {
      id: "audit-target",
      tenantId: tenant.id,
      email: "audit-target@example.invalid",
      displayName: "Audit target",
      passwordHash: null,
      isSuperAdmin: false,
      suspended: false,
    };
    await dependencies.users.save(target);
    for (const [id, name] of [
      ["audit-role-a", "Role A"],
      ["audit-role-b", "Role B"],
    ]) {
      await dependencies.roles.save({
        id,
        tenantId: tenant.id,
        name,
        grants: [],
      });
    }
    await dependencies.roles.assign(target.id, "audit-role-a");
    await dependencies.roles.assign(target.id, "audit-role-b");
    await dependencies.roles.save({
      id: "audit-users-role",
      tenantId: tenant.id,
      name: "Users manager",
      grants: [{ code: "users.manage", dataSourceId: null }],
    });
    await dependencies.roles.assign(owner.id, "audit-users-role");

    const response = await requestJson(app, `/api/users/${target.id}`, {
      method: "PATCH",
      headers: { cookie },
      body: { roleIds: ["audit-role-b"] },
    });

    expect(response.status).toBe(200);
    const record = dependencies.state.auditLogs.find(
      ({ action }) => action === "user.update",
    );
    expect(record).toBeDefined();
    if (!record) throw new Error("user update audit log was not written");
    expect(detailOf(record)).toEqual({
      targetType: "user",
      targetId: target.id,
      changes: null,
    });
  });

  it("records source create and update with changed fields and no secret fields", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    const created = await requestJson(app, "/api/sources", {
      method: "POST",
      headers: { cookie },
      body: {
        name: "Stores",
        urls: ["https://www.example-brand.test/audit/"],
        password: "must-not-be-recorded",
      },
    });
    expect(created.status).toBe(201);
    const sourceId = (await created.json<{ source: { id: string } }>()).source
      .id;
    const updated = await requestJson(app, `/api/sources/${sourceId}`, {
      method: "PATCH",
      headers: { cookie },
      body: { disabled: true },
    });
    expect(updated.status).toBe(200);
    expect(dependencies.state.auditLogs).toHaveLength(2);
    expect(dependencies.state.auditLogs.map(({ action }) => action)).toEqual([
      "source.create",
      "source.update",
    ]);
    const createdLog = dependencies.state.auditLogs[0];
    const updatedLog = dependencies.state.auditLogs[1];
    if (!createdLog || !updatedLog)
      throw new Error("audit logs were not written");
    expect(detailOf(createdLog)).toMatchObject({
      targetType: "data_source",
      targetId: sourceId,
      changes: null,
    });
    expect(detailOf(updatedLog)).toMatchObject({
      targetType: "data_source",
      targetId: sourceId,
      changes: { stopped: { before: false, after: true } },
    });
    expect(createdLog.detail).not.toContain("password");
  });

  it("records Owner changes for roles, invitations, terms, and rules", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    await dependencies.roles.save({
      id: "audit-role",
      tenantId: tenant.id,
      name: "Analyst",
      grants: [],
    });
    await requestJson(app, "/api/roles/audit-role", {
      method: "PATCH",
      headers: { cookie },
      body: { name: "Senior analyst", grants: [] },
    });
    await requestJson(app, "/api/invitations", {
      method: "POST",
      headers: { cookie },
      body: { email: "invited@example.invalid", name: "Invited", roleIds: [] },
    });
    const term = await requestJson(app, "/api/terms", {
      method: "POST",
      headers: { cookie },
      body: { name: "Term", definition: "Before" },
    });
    const termId = (await term.json<{ term: { id: string } }>()).term.id;
    await requestJson(app, `/api/terms/${termId}`, {
      method: "PATCH",
      headers: { cookie },
      body: { definition: "After" },
    });
    const rule = await requestJson(app, "/api/rules", {
      method: "POST",
      headers: { cookie },
      body: { description: "Before" },
    });
    const ruleId = (await rule.json<{ rule: { id: string } }>()).rule.id;
    await requestJson(app, `/api/rules/${ruleId}`, {
      method: "PATCH",
      headers: { cookie },
      body: { description: "After" },
    });
    expect(dependencies.state.auditLogs.map(({ action }) => action)).toEqual([
      "role.update",
      "invitation.create",
      "user.create",
      "term.create",
      "term.update",
      "rule.create",
      "rule.update",
    ]);
    const termCreatedLog = dependencies.state.auditLogs[3];
    if (!termCreatedLog) throw new Error("term audit log was not written");
    expect(detailOf(termCreatedLog)).toMatchObject({
      targetType: "term",
      changes: null,
    });
    expect(
      dependencies.state.auditLogs.every(
        ({ detail }) => !detail.includes("token"),
      ),
    ).toBe(true);
  });

  it("records successful and failed login without password or submitted email", async () => {
    const { app, dependencies } = await prepareOwner();
    dependencies.state.auditLogs.length = 0;
    expect(
      (
        await requestJson(app, "/api/auth/login", {
          method: "POST",
          body: { email: owner.email, password: "password" },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await requestJson(app, "/api/auth/login", {
          method: "POST",
          body: {
            email: "unknown@example.invalid",
            password: "secret-password",
          },
        })
      ).status,
    ).toBe(401);
    expect(dependencies.state.auditLogs.map(({ action }) => action)).toEqual([
      "auth.login.success",
      "auth.login.failure",
    ]);
    expect(dependencies.state.auditLogs[0]).toMatchObject({
      tenantId: tenant.id,
      userId: owner.id,
      occurredAt: "2026-01-01T00:00:00.000Z",
    });
    expect(dependencies.state.auditLogs[1]).toMatchObject({
      tenantId: null,
      userId: null,
    });
    const failedLoginLog = dependencies.state.auditLogs[1];
    if (!failedLoginLog)
      throw new Error("failed login audit log was not written");
    expect(failedLoginLog.detail).not.toContain("secret");
    expect(failedLoginLog.detail).not.toContain("unknown@");
  });

  it("records invitation acceptance using the invitation id, not its token", async () => {
    const { app, dependencies } = await prepareOwner();
    dependencies.state.auditLogs.length = 0;
    await dependencies.users.save({
      id: "invitee",
      tenantId: tenant.id,
      email: "invitee@example.invalid",
      displayName: "Invitee",
      passwordHash: null,
      isSuperAdmin: false,
      suspended: false,
    });
    await dependencies.accountInvitations.save({
      id: "invitation-id",
      tenantId: tenant.id,
      userId: "invitee",
      tokenHash: await invitationTokenHash("invitation-token"),
      expiresAt: "2026-01-02T00:00:00.000Z",
      usedAt: null,
    });
    const response = await requestJson(
      app,
      "/api/invitations/invitation-token/accept",
      { method: "POST", body: { password: "new-password" } },
    );
    expect(response.status).toBe(201);
    const record = dependencies.state.auditLogs.find(
      ({ action }) => action === "invitation.accept",
    );
    expect(record).toBeDefined();
    if (!record) throw new Error("invitation audit log was not written");
    expect(detailOf(record)).toMatchObject({
      targetType: "invitation",
      targetId: "invitation-id",
      changes: null,
    });
    expect(record.detail).not.toContain("invitation-token");
  });
});

describe("audit log listing", () => {
  it("requires permission and returns only the caller tenant with filters and pagination", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    dependencies.state.auditLogs.push(
      ...([
        {
          id: "log-a",
          tenantId: tenant.id,
          userId: owner.id,
          action: "source.update",
          detail: '{"targetType":"data_source"}',
          occurredAt: "2026-01-03T00:00:00.000Z",
        },
        {
          id: "log-b",
          tenantId: tenant.id,
          userId: owner.id,
          action: "role.update",
          detail: '{"targetType":"role"}',
          occurredAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "other-tenant-log",
          tenantId: "other-tenant",
          userId: "other-user",
          action: "source.update",
          detail: "other",
          occurredAt: "2026-01-04T00:00:00.000Z",
        },
      ] as never),
    );
    const response = await requestJson(
      app,
      "/api/audit-logs?from=2026-01-01T00:00:00.000Z&to=2026-01-03T00:00:00.000Z&action=source.update&limit=1&offset=0",
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      logs: [dependencies.state.auditLogs[0]],
      limit: 1,
      offset: 0,
      total: 1,
    });
    expect(
      (
        await requestJson(app, "/api/audit-logs?limit=0", {
          headers: { cookie },
        })
      ).status,
    ).toBe(400);
    expect((await requestJson(app, "/api/audit-logs")).status).toBe(401);
  });

  it("applies inclusive period bounds with and without milliseconds", async () => {
    const { app, cookie, dependencies } = await prepareOwner();
    dependencies.state.auditLogs.push(
      ...([
        {
          id: "period-bound",
          tenantId: tenant.id,
          userId: owner.id,
          action: "source.update",
          detail: "{}",
          occurredAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "period-middle",
          tenantId: tenant.id,
          userId: owner.id,
          action: "source.update",
          detail: "{}",
          occurredAt: "2026-01-01T00:00:00.500Z",
        },
        {
          id: "period-above",
          tenantId: tenant.id,
          userId: owner.id,
          action: "source.update",
          detail: "{}",
          occurredAt: "2026-01-01T00:00:01.000Z",
        },
      ] as never),
    );
    const cases = [
      {
        query: "from=2026-01-01T00:00:00Z",
        occurredAt: [
          "2026-01-01T00:00:01.000Z",
          "2026-01-01T00:00:00.500Z",
          "2026-01-01T00:00:00.000Z",
        ],
      },
      {
        query: "to=2026-01-01T00:00:00Z",
        occurredAt: ["2026-01-01T00:00:00.000Z"],
      },
      {
        query: "from=2026-01-01T00:00:00.000Z&to=2026-01-01T00:00:00.500Z",
        occurredAt: ["2026-01-01T00:00:00.500Z", "2026-01-01T00:00:00.000Z"],
      },
    ];

    for (const testCase of cases) {
      const response = await requestJson(
        app,
        `/api/audit-logs?${testCase.query}`,
        {
          headers: { cookie },
        },
      );
      expect(response.status).toBe(200);
      const body = await response.json<{
        logs: Array<{ occurredAt: string }>;
      }>();
      expect(body.logs.map(({ occurredAt }) => occurredAt)).toEqual(
        testCase.occurredAt,
      );
    }
  });

  it("rejects invalid audit log query parameters with INVALID_QUERY", async () => {
    const { app, cookie } = await prepareOwner();
    const cases = [
      { query: "from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z" },
      { query: "from=2026-01-01T00:00:00" },
      { query: "from=not-a-date" },
      { query: "to=2026-01-01T00:00:00" },
      { query: "limit=0" },
      { query: "limit=201" },
      { query: "limit=1.5" },
      { query: "offset=-1" },
      { query: "offset=abc" },
    ];

    for (const testCase of cases) {
      const response = await requestJson(
        app,
        `/api/audit-logs?${testCase.query}`,
        { headers: { cookie } },
      );
      expect(response.status, testCase.query).toBe(400);
      expect(
        (await response.json<{ error: { code: string } }>()).error.code,
        testCase.query,
      ).toBe("INVALID_QUERY");
    }
  });

  it("rejects a caller without audit-logs.view", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.tenants.save(tenant);
    await dependencies.users.save({
      ...owner,
      passwordHash: await testPasswordHasher.hashPassword("password"),
    });
    await dependencies.roles.save({
      id: "restricted-role",
      tenantId: tenant.id,
      name: "Restricted",
      grants: [],
    });
    await dependencies.roles.assign(owner.id, "restricted-role");
    const app = createWorkerApp(dependencies);
    const login = await requestJson(app, "/api/auth/login", {
      method: "POST",
      body: { email: owner.email, password: "password" },
    });
    expect(
      (
        await requestJson(app, "/api/audit-logs", {
          headers: { cookie: cookieFrom(login) },
        })
      ).status,
    ).toBe(403);
  });
});

describe("SuperAdmin audit writes", () => {
  it("records tenant create, update, enter, and owner creation", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.users.save({
      id: "super-admin",
      tenantId: null,
      email: "super-admin@example.invalid",
      displayName: "SuperAdmin",
      passwordHash: await testPasswordHasher.hashPassword("password"),
      isSuperAdmin: true,
      suspended: false,
    });
    const app = createWorkerApp(dependencies);
    const login = await requestJson(app, "/api/auth/login", {
      method: "POST",
      body: { email: "super-admin@example.invalid", password: "password" },
    });
    const cookie = cookieFrom(login);
    dependencies.state.auditLogs.length = 0;
    const created = await requestJson(app, "/api/admin/tenants", {
      method: "POST",
      headers: { cookie },
      body: { name: "Created tenant" },
    });
    expect(created.status).toBe(201);
    const tenantId = (await created.json<{ tenant: { id: string } }>()).tenant
      .id;
    await requestJson(app, `/api/admin/tenants/${tenantId}`, {
      method: "PATCH",
      headers: { cookie },
      body: { suspended: true },
    });
    await requestJson(app, `/api/admin/tenants/${tenantId}/enter`, {
      method: "POST",
      headers: { cookie },
    });
    await requestJson(app, `/api/admin/tenants/${tenantId}/owners`, {
      method: "POST",
      headers: { cookie },
      body: { email: "new-owner@example.invalid", name: "New owner" },
    });
    expect(dependencies.state.auditLogs.map(({ action }) => action)).toEqual([
      "admin.tenant.create",
      "admin.tenant.update",
      "admin.tenant.enter",
      "admin.tenant.owner.create",
      "user.create",
    ]);
  });
});
