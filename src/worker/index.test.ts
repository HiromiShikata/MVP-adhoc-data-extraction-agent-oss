import { describe, expect, it } from "vitest";
import { createInMemoryD1Database } from "../adapter/sql/InMemoryD1Database.testSupport";
import { productionPasswordHasher } from "../domain/password/passwordHash";
import worker, { dependencies } from "./index";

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
  const composed = dependencies(environment);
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
    passwordHash:
      await productionPasswordHasher.hashPassword("correct-password"),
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
  const login = await worker.fetch(
    new Request("https://worker.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "owner@example.invalid",
        password: "correct-password",
      }),
    }),
    environment as Parameters<typeof worker.fetch>[1],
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
      const response = await worker.fetch(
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
        environment as Parameters<typeof worker.fetch>[1],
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
});
