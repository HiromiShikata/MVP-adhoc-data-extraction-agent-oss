import { describe, expect, it, vi } from "vitest";
import { createInMemoryD1Database } from "../adapter/sql/InMemoryD1Database.testSupport";
import { productionPasswordHasher } from "../domain/password/passwordHash";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { dependencies, fetchWorker } from "./index";

const fetchWithTestHasher = (
  request: Request,
  environment: Parameters<typeof fetchWorker>[1],
) => fetchWorker(request, environment, { passwordHasher: testPasswordHasher });

const authenticatedEnvironment = async (
  allowedImportHosts: string | undefined,
) => {
  const environment = {
    DB: await createInMemoryD1Database(),
    AI: {} as Ai,
    FILES: {} as R2Bucket,
    ALLOW_UNLIMITED_ENTRY_FOR_LOCAL_DEVELOPMENT: "true",
    ...(allowedImportHosts === undefined
      ? {}
      : { ALLOWED_IMPORT_HOSTS: allowedImportHosts }),
  };
  const composed = dependencies(environment, {
    passwordHasher: testPasswordHasher,
  });
  await composed.tenants.save({
    id: "tenant-1",
    name: "Tenant",
    suspended: false,
    monthlyAiCapUsdMicros: 50_000_000,
  });
  await composed.users.save({
    id: "owner-1",
    tenantId: "tenant-1",
    email: "owner@example.invalid",
    displayName: "Owner",
    passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    isSuperAdmin: false,
    suspended: false,
  });
  await composed.roles.save({
    id: "role-owner",
    tenantId: "tenant-1",
    name: "Owner",
    grants: [{ code: "data-sources.manage", dataSourceId: null }],
  });
  await composed.roles.assign("owner-1", "role-owner");
  const login = await fetchWithTestHasher(
    new Request("https://worker.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "owner@example.invalid",
        password: "correct-password",
      }),
    }),
    environment as Parameters<typeof fetchWithTestHasher>[1],
  );
  const cookie = login.headers.get("set-cookie");
  if (!cookie) throw new Error("login did not set a cookie");
  return { environment, cookie: cookie.split(";")[0] };
};

describe("production composition", () => {
  it("wires the production password hasher with 100,000 iterations", () => {
    const composed = dependencies({
      DB: {} as D1Database,
      AI: {} as Ai,
      FILES: {} as R2Bucket,
    });

    expect(composed.passwordHasher).toBe(productionPasswordHasher);
    expect(composed.passwordHasher.iterations).toBe(100000);
  });

  it.each([
    {
      name: "accepts a source URL on the configured host",
      allowedImportHosts: "www.example-brand.test",
      expectedStatus: 201,
      expectedCode: undefined,
    },
    {
      name: "rejects the source URL when the variable is absent",
      allowedImportHosts: undefined,
      expectedStatus: 400,
      expectedCode: "INVALID_SOURCE_URL",
    },
  ])(
    "$name",
    async ({ allowedImportHosts, expectedStatus, expectedCode }) => {
      const { environment, cookie } =
        await authenticatedEnvironment(allowedImportHosts);
      const response = await fetchWithTestHasher(
        new Request("https://worker.example/api/sources", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie,
          },
          body: JSON.stringify({
            name: "Stores",
            urls: ["https://www.example-brand.test/store-a/"],
          }),
        }),
        environment as Parameters<typeof fetchWithTestHasher>[1],
      );
      expect(response.status).toBe(expectedStatus);
      if (expectedCode) {
        expect(
          (await response.json<{ error: { code: string } }>()).error.code,
        ).toBe(expectedCode);
      }
    },
    30_000,
  );

  it("stores a cap notice in the database binding received by the worker", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-02T03:04:05.000Z"));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ MessageId: "message-1" }, { status: 200 }),
      ),
    );
    const environment = {
      DB: await createInMemoryD1Database(),
      AI: {} as Ai,
      FILES: {} as R2Bucket,
      ALLOW_UNLIMITED_ENTRY_FOR_LOCAL_DEVELOPMENT: "true",
      SES_REGION: "us-east-1",
      AWS_ACCESS_KEY_ID: "test-access-key",
      AWS_SECRET_ACCESS_KEY: "test-secret-key",
      MAIL_FROM: "sender@example.invalid",
    };
    const composed = dependencies(environment, {
      passwordHasher: testPasswordHasher,
    });
    await composed.tenants.save({
      id: "tenant-cap",
      name: "Cap Tenant",
      suspended: false,
      monthlyAiCapUsdMicros: 0,
      notifyEmail: "cap-notify@example.invalid",
    });
    await composed.users.save({
      id: "owner-cap",
      tenantId: "tenant-cap",
      email: "cap-owner@example.invalid",
      displayName: "Cap Owner",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
      isSuperAdmin: false,
      suspended: false,
    });
    await composed.roles.save({
      id: "role-cap-owner",
      tenantId: "tenant-cap",
      name: "Owner",
      grants: [{ code: "requests.create-and-view", dataSourceId: null }],
    });
    await composed.roles.assign("owner-cap", "role-cap-owner");

    const login = await fetchWithTestHasher(
      new Request("https://worker.example/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "cap-owner@example.invalid",
          password: "correct-password",
        }),
      }),
      environment as Parameters<typeof fetchWithTestHasher>[1],
    );
    const cookie = login.headers.get("set-cookie");
    if (!cookie) throw new Error("login did not set a cookie");

    try {
      const response = await fetchWithTestHasher(
        new Request("https://worker.example/api/questions", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: cookie.split(";")[0],
          },
          body: JSON.stringify({ text: "Which rows are over the cap?" }),
        }),
        environment as Parameters<typeof fetchWithTestHasher>[1],
      );

      expect(response.status).toBe(429);
      const notices = await environment.DB.prepare(
        "SELECT tenant_id, month FROM ai_cap_notices",
      ).all<{ tenant_id: string; month: string }>();
      expect(notices.results).toHaveLength(1);
      expect(notices.results[0]).toMatchObject({
        tenant_id: "tenant-cap",
        month: "2026-01",
      });
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});
