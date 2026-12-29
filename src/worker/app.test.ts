import { describe, expect, it } from "vitest";
import { invitationTokenHash } from "../domain/invitation/invitationTokenHash";
import { InMemoryEmailSender } from "../domain/mail/InMemoryEmailSender";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import type { ModelTurn } from "../domain/usecase/adapter-interface/model/ModelPort";
import type { PageStoragePort } from "../domain/usecase/adapter-interface/storage/PageStoragePort";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const tenant = {
  id: "tenant-1",
  name: "Test tenant",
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
const permissionedRole = {
  id: "role-owner",
  tenantId: tenant.id,
  name: "Owner",
  grants: [
    { code: "requests.create-and-view", dataSourceId: null },
    { code: "request-results.view", dataSourceId: null },
    { code: "data-sources.manage", dataSourceId: null },
    { code: "imports.run", dataSourceId: null },
    { code: "spot-support.handle", dataSourceId: null },
    { code: "rules-and-terms.manage", dataSourceId: null },
  ],
};

const prepared = async () => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save(tenant);
  await dependencies.users.save({
    ...owner,
    passwordHash: await testPasswordHasher.hashPassword("correct-password"),
  });
  await dependencies.roles.save(permissionedRole);
  await dependencies.roles.assign(owner.id, permissionedRole.id);
  return dependencies;
};

const loggedIn = async (
  dependencies: Awaited<ReturnType<typeof prepared>>,
  email = owner.email,
) => {
  const login = await requestJson(
    createWorkerApp(dependencies),
    "/api/auth/login",
    {
      method: "POST",
      body: { email, password: "correct-password" },
    },
  );
  return cookieFrom(login);
};

const answerTurn = (toolCalls: ModelTurn["toolCalls"]): ModelTurn => ({
  stopReason: "tool_use",
  text: "",
  toolCalls,
  usage: { inputTokens: 1, cacheReadTokens: 0, outputTokens: 1 },
});

describe("worker HTTP API acceptance", () => {
  it("rejects a customer host when no import hosts are allowed", async () => {
    const dependencies = await prepared();
    dependencies.allowedImportHosts = [];
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: {
          name: "Stores",
          urls: ["https://www.example-brand.test/store-a/"],
        },
      },
    );
    expect(response.status).toBe(400);
    expect(
      (await response.json<{ error: { code: string } }>()).error.code,
    ).toBe("INVALID_SOURCE_URL");
  });

  it("returns 500 and sends one serverError notice for an unhandled error", async () => {
    const dependencies = await prepared();
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    await dependencies.importedRows.saveImport({
      importId: "import-1",
      tenantId: tenant.id,
      dataSourceId: "source-1",
      executedByUserId: owner.id,
      executedAt: "2026-01-01T00:00:00.000Z",
      rows: [],
    });
    const emailSender = new InMemoryEmailSender();
    dependencies.emailSender = emailSender;
    dependencies.operatorEmail = "operator@example.invalid";
    dependencies.mailFrom = "from@example.invalid";
    dependencies.questions.save = async () => {
      throw new Error("unexpected repository failure");
    };
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/questions",
      {
        method: "POST",
        headers: { cookie },
        body: { text: "質問" },
      },
    );
    expect(response.status).toBe(500);
    expect(emailSender.sent).toHaveLength(1);
    expect(emailSender.sent[0]?.subject).toContain("serverError");
  });

  it("records a 4xx response without request body or cookie text", async () => {
    const dependencies = await prepared();
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources?secret=request-body",
      {
        method: "POST",
        headers: { cookie: "session=private-cookie" },
        body: { password: "private-body" },
      },
    );
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    const record = (
      await dependencies.operatorErrorRecords.findUnsummarized()
    )[0];
    expect(record?.category).toBe("clientError");
    expect(record?.detail).toContain("POST");
    expect(record?.detail).toContain(String(response.status));
    expect(record?.detail).not.toContain("private-body");
    expect(record?.detail).not.toContain("private-cookie");
  });

  it("keeps the original 500 when serverError notification fails", async () => {
    const dependencies = await prepared();
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    await dependencies.importedRows.saveImport({
      importId: "import-1",
      tenantId: tenant.id,
      dataSourceId: "source-1",
      executedByUserId: owner.id,
      executedAt: "2026-01-01T00:00:00.000Z",
      rows: [],
    });
    dependencies.emailSender = new InMemoryEmailSender("notification failed");
    dependencies.operatorEmail = "operator@example.invalid";
    dependencies.mailFrom = "from@example.invalid";
    dependencies.questions.save = async () => {
      throw new Error("unexpected repository failure");
    };
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/questions",
      {
        method: "POST",
        headers: { cookie },
        body: { text: "質問" },
      },
    );
    expect(response.status).toBe(500);
  });

  it("returns 401 for a request without a session", async () => {
    expect(
      (await requestJson(createWorkerApp(await prepared()), "/api/sources"))
        .status,
    ).toBe(401);
  });

  it("returns 200 for a valid login and provides the session cookie", async () => {
    const dependencies = await prepared();
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/auth/login",
      {
        method: "POST",
        body: { email: owner.email, password: "correct-password" },
      },
    );
    expect(response.status).toBe(200);
    expect(cookieFrom(response)).toMatch(/^session=/);
  });

  it("returns 401 for a wrong password", async () => {
    const dependencies = await prepared();
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/auth/login",
      {
        method: "POST",
        body: { email: owner.email, password: "wrong-password" },
      },
    );
    expect(response.status).toBe(401);
  });

  it("returns 401 for a disabled user", async () => {
    const dependencies = await prepared();
    await dependencies.users.save({
      ...owner,
      suspended: true,
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    });
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/auth/login",
      {
        method: "POST",
        body: { email: owner.email, password: "correct-password" },
      },
    );
    expect(response.status).toBe(401);
  });

  it("returns 201 when an invitation is accepted", async () => {
    const dependencies = await prepared();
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
      id: "inv-1",
      tenantId: tenant.id,
      userId: "invitee",
      tokenHash: await invitationTokenHash("invitation-token"),
      expiresAt: "2026-01-02T00:00:00.000Z",
      usedAt: null,
    });
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/invitations/invitation-token/accept",
      { method: "POST", body: { password: "new-password" } },
    );
    expect(response.status).toBe(201);
  });

  it("returns 409 when an invitation is reused", async () => {
    const dependencies = await prepared();
    await dependencies.accountInvitations.save({
      id: "inv-1",
      tenantId: tenant.id,
      userId: owner.id,
      tokenHash: await invitationTokenHash("used-token"),
      expiresAt: "2026-01-02T00:00:00.000Z",
      usedAt: "2026-01-01T00:00:00.000Z",
    });
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/invitations/used-token/accept",
      { method: "POST", body: { password: "new-password" } },
    );
    expect(response.status).toBe(409);
  });

  it("returns 410 for an expired invitation", async () => {
    const dependencies = await prepared();
    await dependencies.accountInvitations.save({
      id: "inv-1",
      tenantId: tenant.id,
      userId: owner.id,
      tokenHash: await invitationTokenHash("expired-token"),
      expiresAt: "2025-12-31T23:59:59.000Z",
      usedAt: null,
    });
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/invitations/expired-token/accept",
      { method: "POST", body: { password: "new-password" } },
    );
    expect(response.status).toBe(410);
  });

  it("returns 403 when the session lacks the permission", async () => {
    const dependencies = await prepared();
    await dependencies.roles.save({
      id: "role-empty",
      tenantId: tenant.id,
      name: "Viewer",
      grants: [],
    });
    const restrictedUser = {
      ...owner,
      id: "restricted-user",
      email: "restricted-user@example.invalid",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    };
    await dependencies.users.save(restrictedUser);
    await dependencies.roles.assign(restrictedUser.id, "role-empty");
    const cookie = await loggedIn(dependencies, restrictedUser.email);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources",
      { headers: { cookie } },
    );
    expect(response.status).toBe(403);
  });

  it("returns 404 for a source in another tenant", async () => {
    const dependencies = await prepared();
    await dependencies.dataSources.save({
      id: "other-source",
      tenantId: "tenant-2",
      name: "Other",
      sourceUrl: "https://www.example-brand.test/other/",
      stopped: false,
    });
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources/other-source",
      { headers: { cookie } },
    );
    expect(response.status).toBe(404);
  });

  it("returns 403 for a tenant route used by a non-SuperAdmin", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/admin/tenants",
      { headers: { cookie } },
    );
    expect(response.status).toBe(403);
  });

  it("returns 400 for a source URL outside the allowed import hosts", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: { name: "Unsafe", urls: ["https://example.com/evil"] },
      },
    );
    expect(response.status).toBe(400);
  });

  it("returns 201 and stores the normalized URL for any public https host", async () => {
    const publicUrls = [
      "https://www.example.com/a",
      "https://example.org/stores/tokyo",
      "https://www.example-brand.test/store-a/",
    ];
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const generic = { ...dependencies, allowedImportHosts: [] };
    for (const url of publicUrls) {
      const response = await requestJson(
        createWorkerApp(generic, {
          DATA_SOURCE_GENERALIZATION_ENABLED: "true",
        }),
        "/api/sources",
        {
          method: "POST",
          headers: { cookie },
          body: { name: "Public", urls: [url] },
        },
      );
      expect(response.status).toBe(201);
      const body = (await response.json()) as {
        source: { sourceUrl: string; urls: string[] };
      };
      expect(body.source.sourceUrl).toBe(url);
      expect(body.source.urls).toEqual([url]);
    }
    expect(
      dependencies.state.dataSources.map((source) => source.sourceUrl),
    ).toEqual(publicUrls);
  });

  it("returns 400 INVALID_SOURCE_URL for non-https, credentialed, internal and non-URL source URLs and stores nothing", async () => {
    const rejectedUrls = [
      "http://www.example.com/a",
      "ftp://www.example.com/a",
      "file:///etc/passwd",
      "https://user:secret@www.example.com/a",
      "https://localhost/",
      "https://api.localhost/",
      "https://127.0.0.1/",
      "https://0.0.0.0/",
      "https://10.0.0.1/",
      "https://172.16.0.1/",
      "https://192.168.0.1/",
      "https://169.254.169.254/latest/meta-data/",
      "https://[::1]/",
      "https://[::]/",
      "https://[fc00::1]/",
      "https://[fe80::1]/",
      "https://[::ffff:127.0.0.1]/",
      "https://[::ffff:10.0.0.1]/",
      "not a url",
    ];
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    for (const url of rejectedUrls) {
      const response = await requestJson(
        createWorkerApp(dependencies),
        "/api/sources",
        {
          method: "POST",
          headers: { cookie },
          body: { name: "Rejected", urls: [url] },
        },
      );
      expect(response.status, url).toBe(400);
      const body = (await response.json()) as { error: { code: string } };
      expect(body.error.code, url).toBe("INVALID_SOURCE_URL");
    }
    expect(dependencies.state.dataSources).toEqual([]);
  });

  it("stores a generic source without sourceKind or fileKey keys when the body carries source_kind and file_key", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(
        { ...dependencies, allowedImportHosts: [] },
        {
          DATA_SOURCE_GENERALIZATION_ENABLED: "true",
        },
      ),
      "/api/sources",
      {
        method: "POST",
        headers: { cookie },
        body: {
          name: "Generic",
          urls: ["https://www.example.com/a"],
          source_kind: "csv",
          file_key: "uploads/stores.csv",
          sourceKind: "csv",
          fileKey: "uploads/stores.csv",
        },
      },
    );
    expect(response.status).toBe(201);
    expect(dependencies.state.dataSources).toHaveLength(1);
    const [stored] = dependencies.state.dataSources;
    expect(stored).toBeDefined();
    const keys = Object.keys(stored ?? {});
    for (const forbidden of [
      "sourceKind",
      "fileKey",
      "source_kind",
      "file_key",
    ]) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it("does not create a CSV source from a text/csv request body", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const response = await createWorkerApp(dependencies).request(
      new Request("https://test.invalid/api/sources", {
        method: "POST",
        headers: { cookie, "content-type": "text/csv" },
        body: "name,url\nStore A,https://www.example.com/a\n",
      }),
    );
    expect(response.status).not.toBe(500);
    for (const stored of dependencies.state.dataSources) {
      const keys = Object.keys(stored);
      expect(keys).not.toContain("sourceKind");
      expect(keys).not.toContain("fileKey");
    }
  });

  it("imports rows from a real store-page-shaped fixture", async () => {
    const dependencies = await prepared();
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    dependencies.importPage.fetchPage = async () =>
      `<script type="application/ld+json">{"@type":"ExerciseGym","name":"Store A","telephone":"000-0000-0000","address":{"postalCode":"000-0000","addressRegion":"Example Prefecture","addressLocality":"Example City","streetAddress":"1-2-3 Example"}}</script>`;
    const cookie = await loggedIn(dependencies);
    const created = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources/source-1/imports",
      {
        method: "POST",
        headers: { cookie },
        body: { urls: ["https://www.example-brand.test/store-a/"] },
      },
    );
    expect(created.status).toBe(201);
  });

  it("returns 201 with answer rows equal to the SQL executor result", async () => {
    const dependencies = await prepared();
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    await dependencies.importedRows.saveImport({
      importId: "import-1",
      tenantId: tenant.id,
      dataSourceId: "source-1",
      executedByUserId: owner.id,
      executedAt: "2026-01-01T00:00:00.000Z",
      rows: [],
    });
    const rows = [{ store_name: "Store A" }, { store_name: "Store B" }];
    dependencies.sqlExecutor.execute = async () => rows;
    let calls = 0;
    dependencies.model.converse = async () => {
      calls += 1;
      return calls === 1
        ? answerTurn([
            {
              id: "sql",
              name: "run_select",
              input: { sql: "SELECT store_name FROM imported_rows" },
            },
          ])
        : answerTurn([
            {
              id: "answer",
              name: "submit_answer",
              input: { columns: ["store_name"], definitions: [] },
            },
          ]);
    };
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/questions",
      {
        method: "POST",
        headers: { cookie },
        body: { text: "店舗名を出してください" },
      },
    );
    expect(response.status).toBe(201);
    expect(
      (await response.json<{ question: { id: string } }>()).question.id,
    ).toBeTruthy();
    expect(dependencies.state.answers[0]?.rows).toEqual(rows);
  });

  it("reports answered questions with executed SQL and import citations", async () => {
    const dependencies = await prepared();
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    await dependencies.importedRows.saveImport({
      importId: "import-1",
      tenantId: tenant.id,
      dataSourceId: "source-1",
      executedByUserId: owner.id,
      executedAt: "2026-01-01T00:00:00.000Z",
      rows: [
        { id: "row-1", rowKey: "store-a", fields: { store_name: "Store A" } },
      ],
    });
    dependencies.sqlExecutor.execute = async () => [{ store_name: "Store A" }];
    let turn = 0;
    dependencies.model.converse = async () =>
      answerTurn(
        ++turn === 1
          ? [
              {
                id: "sql",
                name: "run_select",
                input: { sql: "SELECT store_name FROM imported_rows" },
              },
            ]
          : [
              {
                id: "answer",
                name: "submit_answer",
                input: { columns: ["store_name"], definitions: [] },
              },
            ],
      );
    const cookie = await loggedIn(dependencies);
    const created = await requestJson(
      createWorkerApp(dependencies),
      "/api/questions",
      {
        method: "POST",
        headers: { cookie },
        body: { text: "店舗名" },
      },
    );
    const questionId = (await created.json<{ question: { id: string } }>())
      .question.id;
    const list = await requestJson(
      createWorkerApp(dependencies),
      "/api/questions",
      { headers: { cookie } },
    );
    expect(
      (await list.json<{ questions: { status: string }[] }>()).questions[0]
        ?.status,
    ).toBe("answered");
    const detail = await requestJson(
      createWorkerApp(dependencies),
      `/api/questions/${questionId}`,
      { headers: { cookie } },
    );
    const body = await detail.json<{
      answer: {
        sqlText: string;
        citations: {
          dataSourceName: string;
          importId: string;
          executedAt: string;
        }[];
      };
    }>();
    expect(body.answer.sqlText).toBe("SELECT store_name FROM imported_rows");
    expect(body.answer.citations[0]).toMatchObject({
      dataSourceName: "Stores",
      importId: "import-1",
      executedAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("returns 200 for CSV download with the answer header and rows", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/questions/question-1/csv",
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("store_name");
  });

  it("returns 201 and lists an escalated spot-support request", async () => {
    const dependencies = await prepared();
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    await dependencies.importedRows.saveImport({
      importId: "import-1",
      tenantId: tenant.id,
      dataSourceId: "source-1",
      executedByUserId: owner.id,
      executedAt: "2026-01-01T00:00:00.000Z",
      rows: [],
    });
    dependencies.model.converse = async () =>
      answerTurn([
        {
          id: "support",
          name: "ask_spot_support",
          input: { reason: "ambiguous" },
        },
      ]);
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/questions",
      {
        method: "POST",
        headers: { cookie },
        body: { text: "判断できない質問" },
      },
    );
    expect(response.status).toBe(201);
    expect(dependencies.state.spotSupportRequests).toHaveLength(1);
  });

  it("lists an escalated request on the spot-support screen", async () => {
    const dependencies = await prepared();
    await dependencies.spotSupportRequests.save({
      id: "support-1",
      tenantId: tenant.id,
      questionId: "question-1",
      reason: "ambiguous",
      status: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/spot-support-requests",
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
    expect(
      (
        await response.json<{
          requests: { id: string; questionText: string; reason: string }[];
        }>()
      ).requests,
    ).toEqual([
      {
        id: "support-1",
        questionText: expect.any(String),
        reason: "ambiguous",
      },
    ]);
  });

  it("returns 200 after resolving support and includes the term and rule in the next prompt", async () => {
    const dependencies = await prepared();
    const cookie = await loggedIn(dependencies);
    await dependencies.spotSupportRequests.save({
      id: "support-1",
      tenantId: tenant.id,
      questionId: "question-1",
      reason: "ambiguous",
      status: "open",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/spot-support-requests/support-1",
      {
        method: "PATCH",
        headers: { cookie },
        body: {
          resolution: "Use active members",
          terms: [
            {
              name: "active member",
              definition: "A member with a current contract",
            },
          ],
          rules: [{ description: "Prefer the latest import" }],
        },
      },
    );
    expect(response.status).toBe(200);
    expect(dependencies.state.terms[0]?.definition).toBe(
      "A member with a current contract",
    );
    expect(dependencies.state.rules[0]?.description).toBe(
      "Prefer the latest import",
    );
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    await dependencies.importedRows.saveImport({
      importId: "import-1",
      tenantId: tenant.id,
      dataSourceId: "source-1",
      executedByUserId: owner.id,
      executedAt: "2026-01-01T00:00:00.000Z",
      rows: [],
    });
    let prompt = "";
    dependencies.model.converse = async (input) => {
      prompt = input.systemPrompt;
      return answerTurn([
        {
          id: "support",
          name: "ask_spot_support",
          input: { reason: "follow-up" },
        },
      ]);
    };
    await requestJson(createWorkerApp(dependencies), "/api/questions", {
      method: "POST",
      headers: { cookie },
      body: { text: "follow-up" },
    });
    expect(prompt).toContain("active member");
    expect(prompt).toContain("Prefer the latest import");
  });

  it("returns 400 for non-SELECT SQL without executing it", async () => {
    const dependencies = await prepared();
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Stores",
      sourceUrl: "https://www.example-brand.test/store-a/",
      stopped: false,
    });
    await dependencies.importedRows.saveImport({
      importId: "import-1",
      tenantId: tenant.id,
      dataSourceId: "source-1",
      executedByUserId: owner.id,
      executedAt: "2026-01-01T00:00:00.000Z",
      rows: [],
    });
    dependencies.model.converse = async () =>
      answerTurn([
        {
          id: "sql",
          name: "run_select",
          input: { sql: "DELETE FROM imported_rows" },
        },
      ]);
    const executed: string[] = [];
    dependencies.sqlExecutor.execute = async (input) => {
      executed.push(input.guardedSql);
      return [];
    };
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/questions",
      { method: "POST", headers: { cookie }, body: { text: "店舗名" } },
    );
    expect(response.status).toBe(400);
    expect(executed).toHaveLength(0);
  });

  it("returns 429 at the monthly cap without calling the model", async () => {
    const dependencies = await prepared();
    dependencies.state.aiUsage.push({
      tenantId: tenant.id,
      questionId: "old",
      costUsdMicros: tenant.monthlyAiCapUsdMicros,
      recordedAt: "2026-01-01T00:00:00.000Z",
    });
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/questions",
      { method: "POST", headers: { cookie }, body: { text: "店舗名" } },
    );
    expect(response.status).toBe(429);
    expect(dependencies.modelCalls).toHaveLength(0);
  });

  it("notifies only owners whose role belongs to the capped tenant", async () => {
    const dependencies = createInMemoryDependencies();
    const tenantA = { ...tenant, id: "tenant-a" };
    const tenantB = { ...tenant, id: "tenant-b" };
    const ownerA = {
      ...owner,
      id: "owner-a",
      tenantId: tenantA.id,
      email: "owner-a@example.invalid",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    };
    const memberOfA = {
      ...owner,
      id: "member-a",
      tenantId: tenantA.id,
      email: "member-a@example.invalid",
      passwordHash: null,
    };
    await dependencies.tenants.save(tenantA);
    await dependencies.tenants.save(tenantB);
    await dependencies.users.save(ownerA);
    await dependencies.users.save(memberOfA);
    await dependencies.roles.save({
      id: "owner-role-a",
      tenantId: tenantA.id,
      name: "Owner",
      isOwner: true,
      grants: [{ code: "requests.create-and-view", dataSourceId: null }],
    });
    await dependencies.roles.save({
      id: "member-role-a",
      tenantId: tenantA.id,
      name: "Member",
      isOwner: false,
      grants: [],
    });
    await dependencies.roles.save({
      id: "owner-role-b",
      tenantId: tenantB.id,
      name: "Owner",
      isOwner: true,
      grants: [],
    });
    await dependencies.roles.assign(ownerA.id, "owner-role-a");
    await dependencies.roles.assign(memberOfA.id, "member-role-a");
    await dependencies.roles.assign(memberOfA.id, "owner-role-b");
    dependencies.state.aiUsage.push({
      tenantId: tenantA.id,
      questionId: "old-question",
      costUsdMicros: tenantA.monthlyAiCapUsdMicros,
      recordedAt: "2026-01-01T00:00:00.000Z",
    });
    const emailSender = new InMemoryEmailSender();
    const appDependencies = Object.assign(dependencies, {
      emailSender,
      aiCapNoticeRepository: {
        claim: async () => "claimed" as const,
        release: async () => {},
      },
    });
    const cookie = await loggedIn(appDependencies, ownerA.email);

    const response = await requestJson(
      createWorkerApp(appDependencies),
      "/api/questions",
      {
        method: "POST",
        headers: { cookie },
        body: { text: "店舗名" },
      },
    );

    expect(response.status).toBe(429);
    expect(emailSender.sent.map((message) => message.to)).toEqual([
      ownerA.email,
    ]);
  });

  it("allows permissions granted by each of a user's roles", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.tenants.save(tenant);
    await dependencies.users.save({
      ...owner,
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    });
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Source 1",
      sourceUrl: "https://www.example-brand.test/source-1/",
      stopped: false,
    });
    await dependencies.dataSources.save({
      id: "source-2",
      tenantId: tenant.id,
      name: "Source 2",
      sourceUrl: "https://www.example-brand.test/source-2/",
      stopped: false,
    });
    await dependencies.roles.save({
      id: "role-source-1",
      tenantId: tenant.id,
      name: "Source 1 viewer",
      grants: [{ code: "data-sources.manage", dataSourceId: "source-1" }],
    });
    await dependencies.roles.save({
      id: "role-source-2",
      tenantId: tenant.id,
      name: "Source 2 viewer",
      grants: [{ code: "data-sources.manage", dataSourceId: "source-2" }],
    });
    await dependencies.roles.assign(owner.id, "role-source-1");
    await dependencies.roles.assign(owner.id, "role-source-2");

    const cookie = await loggedIn(dependencies);
    const source1 = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources/source-1",
      { headers: { cookie } },
    );
    const source2 = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources/source-2",
      { headers: { cookie } },
    );
    expect(source1.status).toBe(200);
    expect(source2.status).toBe(200);
  });

  it("keeps grants for a user with a single role", async () => {
    const dependencies = createInMemoryDependencies();
    await dependencies.tenants.save(tenant);
    await dependencies.users.save({
      ...owner,
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    });
    await dependencies.dataSources.save({
      id: "source-1",
      tenantId: tenant.id,
      name: "Source 1",
      sourceUrl: "https://www.example-brand.test/source-1/",
      stopped: false,
    });
    await dependencies.roles.save({
      id: "role-source-1",
      tenantId: tenant.id,
      name: "Source 1 viewer",
      grants: [{ code: "data-sources.manage", dataSourceId: "source-1" }],
    });
    await dependencies.roles.assign(owner.id, "role-source-1");

    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(dependencies),
      "/api/sources/source-1",
      { headers: { cookie } },
    );
    expect(response.status).toBe(200);
  });
});

const sourceUrlFixture = "https://www.example.com/a";
const rejectedSourceUrls = [
  "http://www.example.com/a",
  "ftp://www.example.com/a",
  "file:///etc/passwd",
  "https://user:secret@www.example.com/a",
  "https://localhost/",
  "https://api.localhost/",
  "https://127.0.0.1/",
  "https://0.0.0.0/",
  "https://10.0.0.1/",
  "https://172.16.0.1/",
  "https://192.168.0.1/",
  "https://169.254.169.254/latest/meta-data/",
  "https://[::1]/",
  "https://[::]/",
  "https://[fc00::1]/",
  "https://[fe80::1]/",
  "https://[::ffff:127.0.0.1]/",
  "https://[::ffff:10.0.0.1]/",
  "not a url",
];

describe("PATCH /api/sources/:id source URL validation", () => {
  it("returns 400 INVALID_SOURCE_URL for each invalid URL and leaves the stored source unchanged", async () => {
    const dependencies = await prepared();
    const stored = {
      id: "source-patch-1",
      tenantId: tenant.id,
      name: "Existing",
      sourceUrl: sourceUrlFixture,
      urls: [sourceUrlFixture],
      stopped: false,
    };
    await dependencies.dataSources.save(stored);
    const cookie = await loggedIn(dependencies);
    const generalized = createWorkerApp(
      { ...dependencies, allowedImportHosts: [] },
      { DATA_SOURCE_GENERALIZATION_ENABLED: "true" },
    );
    for (const url of rejectedSourceUrls) {
      const response = await requestJson(
        generalized,
        `/api/sources/${stored.id}`,
        { method: "PATCH", headers: { cookie }, body: { urls: [url] } },
      );
      expect(response.status, url).toBe(400);
      const body = (await response.json()) as { error: { code: string } };
      expect(body.error.code, url).toBe("INVALID_SOURCE_URL");
      expect(await dependencies.dataSources.findById(stored.id), url).toEqual(
        stored,
      );
    }
  });
});

const pageKeyMigrationBytes = new Uint8Array([
  0, 255, 128, 10, 13, 0xe3, 0x81, 0x82,
]);
const superAdminAccount = {
  id: "superadmin-1",
  tenantId: null,
  email: "superadmin@example.invalid",
  displayName: "SuperAdmin",
  suspended: false,
  isSuperAdmin: true,
};

const createFakePageStorage = (seed: Record<string, Uint8Array>) => {
  const objects = new Map<string, Uint8Array>(Object.entries(seed));
  const writes: string[] = [];
  const port: PageStoragePort = {
    list: async (prefix) =>
      [...objects.keys()].filter((key) => key.startsWith(prefix)),
    get: async (key) => objects.get(key) ?? null,
    put: async (key, value) => {
      writes.push(`put ${key}`);
      objects.set(
        key,
        typeof value === "string"
          ? new TextEncoder().encode(value)
          : new Uint8Array(value),
      );
    },
    delete: async (key) => {
      writes.push(`delete ${key}`);
      objects.delete(key);
    },
  };
  return { port, objects, writes };
};

describe("POST /api/admin/page-key-migration", () => {
  const legacyKey = `pages/${encodeURIComponent(sourceUrlFixture)}`;
  const tenantKey = `tenants/${tenant.id}/pages/${encodeURIComponent(sourceUrlFixture)}`;
  const expectedPlanned = [{ fromKey: legacyKey, toKey: tenantKey }];

  const importsReportingEverySource = {
    latestImportId: async () => "import-1",
  };

  const withPageStorage = (
    dependencies: Awaited<ReturnType<typeof prepared>>,
    port: PageStoragePort,
  ) => ({
    ...dependencies,
    pageStorage: port,
    imports: importsReportingEverySource,
  });

  const seedSource = async (
    dependencies: Awaited<ReturnType<typeof prepared>>,
  ) => {
    await dependencies.dataSources.save({
      id: "source-migration-1",
      tenantId: tenant.id,
      name: "Migrated",
      sourceUrl: sourceUrlFixture,
      urls: [sourceUrlFixture],
      stopped: false,
    });
  };

  const superAdminCookie = async (
    dependencies: Awaited<ReturnType<typeof prepared>>,
  ) => {
    await dependencies.users.save({
      ...superAdminAccount,
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    });
    const login = await requestJson(
      createWorkerApp(dependencies),
      "/api/auth/login",
      {
        method: "POST",
        body: { email: superAdminAccount.email, password: "correct-password" },
      },
    );
    return cookieFrom(login);
  };

  it("returns 403 for a tenant owner and performs no storage writes", async () => {
    const dependencies = await prepared();
    await seedSource(dependencies);
    const storage = createFakePageStorage({
      [legacyKey]: pageKeyMigrationBytes,
    });
    const cookie = await loggedIn(dependencies);
    const response = await requestJson(
      createWorkerApp(withPageStorage(dependencies, storage.port)),
      "/api/admin/page-key-migration",
      { method: "POST", headers: { cookie }, body: { apply: true } },
    );
    expect(response.status).toBe(403);
    expect(storage.writes).toEqual([]);
    expect(storage.objects.has(legacyKey)).toBe(true);
    expect(storage.objects.has(tenantKey)).toBe(false);
  });

  it("returns the planned moves with apply false and performs no writes", async () => {
    const dependencies = await prepared();
    await seedSource(dependencies);
    const storage = createFakePageStorage({
      [legacyKey]: pageKeyMigrationBytes,
    });
    const withStorage = withPageStorage(dependencies, storage.port);
    const cookie = await superAdminCookie(withStorage);
    const response = await requestJson(
      createWorkerApp(withStorage),
      "/api/admin/page-key-migration",
      { method: "POST", headers: { cookie }, body: { apply: false } },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      result: {
        applied: false,
        planned: expectedPlanned,
        copiedKeys: [],
        failures: [],
        unmapped: [],
        alreadyMigrated: [],
      },
    });
    expect(storage.writes).toEqual([]);
    expect(storage.objects.has(legacyKey)).toBe(true);
  });

  it("copies the pages with apply true and the new keys hold the same bytes", async () => {
    const dependencies = await prepared();
    await seedSource(dependencies);
    const storage = createFakePageStorage({
      [legacyKey]: pageKeyMigrationBytes,
    });
    const withStorage = withPageStorage(dependencies, storage.port);
    const cookie = await superAdminCookie(withStorage);
    const response = await requestJson(
      createWorkerApp(withStorage),
      "/api/admin/page-key-migration",
      { method: "POST", headers: { cookie }, body: { apply: true } },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      result: {
        applied: true,
        planned: expectedPlanned,
        copiedKeys: [legacyKey],
        failures: [],
        unmapped: [],
        alreadyMigrated: [],
      },
    });
    expect(storage.objects.get(tenantKey)).toEqual(pageKeyMigrationBytes);
  });

  it("copies a legacy key shared by two tenants once in copiedKeys and writes a key for each tenant", async () => {
    const dependencies = await prepared();
    const secondTenant = { ...tenant, id: "tenant-2", name: "Second tenant" };
    await dependencies.tenants.save(secondTenant);
    await dependencies.dataSources.save({
      id: "source-migration-1",
      tenantId: tenant.id,
      name: "Migrated",
      sourceUrl: sourceUrlFixture,
      urls: [sourceUrlFixture],
      stopped: false,
    });
    await dependencies.dataSources.save({
      id: "source-migration-2",
      tenantId: secondTenant.id,
      name: "Migrated for second tenant",
      sourceUrl: sourceUrlFixture,
      urls: [sourceUrlFixture],
      stopped: false,
    });
    const secondTenantKey = `tenants/${secondTenant.id}/pages/${encodeURIComponent(sourceUrlFixture)}`;
    const storage = createFakePageStorage({
      [legacyKey]: pageKeyMigrationBytes,
    });
    const withStorage = withPageStorage(dependencies, storage.port);
    const cookie = await superAdminCookie(withStorage);
    const response = await requestJson(
      createWorkerApp(withStorage),
      "/api/admin/page-key-migration",
      { method: "POST", headers: { cookie }, body: { apply: true } },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      result: { copiedKeys: string[]; failures: unknown[] };
    };
    expect(body.result.copiedKeys).toEqual([legacyKey]);
    expect(body.result.failures).toEqual([]);
    expect(storage.objects.get(tenantKey)).toEqual(pageKeyMigrationBytes);
    expect(storage.objects.get(secondTenantKey)).toEqual(pageKeyMigrationBytes);
  });

  it("returns an alreadyMigrated array in the result, empty when no legacy key already has its tenant destinations", async () => {
    const dependencies = await prepared();
    await seedSource(dependencies);
    const storage = createFakePageStorage({
      [legacyKey]: pageKeyMigrationBytes,
    });
    const withStorage = withPageStorage(dependencies, storage.port);
    const cookie = await superAdminCookie(withStorage);
    const response = await requestJson(
      createWorkerApp(withStorage),
      "/api/admin/page-key-migration",
      { method: "POST", headers: { cookie }, body: { apply: true } },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      result: { alreadyMigrated: unknown };
    };
    expect(Array.isArray(body.result.alreadyMigrated)).toBe(true);
    expect(body.result.alreadyMigrated).toEqual([]);
  });
});
