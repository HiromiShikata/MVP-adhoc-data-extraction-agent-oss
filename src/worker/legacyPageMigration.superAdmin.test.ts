import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../domain/password/passwordHash.testSupport";
import { createWorkerApp } from "./app";
import {
  cookieFrom,
  createInMemoryDependencies,
  requestJson,
} from "./app.testSupport";

const migrationPath = "/api/admin/legacy-page-migration";
const legacyPageKey = (url: string) => `pages/${encodeURIComponent(url)}`;
const tenantPageKey = (tenantId: string, url: string) =>
  `tenants/${tenantId}/${legacyPageKey(url)}`;

class InMemoryMigrationStorage {
  readonly writes: Array<{ key: string; value: string }> = [];
  readonly deletes: string[] = [];
  readonly reads: string[] = [];

  constructor(readonly objects: Map<string, string>) {}

  async list(prefix: string) {
    this.reads.push(prefix);
    return [...this.objects.keys()].filter((key) => key.startsWith(prefix));
  }

  async get(key: string) {
    this.reads.push(key);
    return this.objects.get(key) ?? null;
  }

  async put(key: string, value: string) {
    this.objects.set(key, value);
    this.writes.push({ key, value });
  }

  async delete(key: string) {
    this.objects.delete(key);
    this.deletes.push(key);
  }
}

const login = async (
  dependencies: ReturnType<typeof createInMemoryDependencies>,
  email: string,
) => {
  const response = await requestJson(
    createWorkerApp(dependencies),
    "/api/auth/login",
    {
      method: "POST",
      body: { email, password: "correct-password" },
    },
  );
  return cookieFrom(response);
};

describe("legacy page migration SuperAdmin authorization", () => {
  it.each([
    { execute: false, expectedWrites: 0, expectedDeletes: 0 },
    { execute: true, expectedWrites: 1, expectedDeletes: 1 },
  ])(
    "allows the designated SuperAdmin to run the migration",
    async (testCase) => {
      const url = `https://example.com/${testCase.execute ? "execute" : "dry-run"}`;
      const storage = new InMemoryMigrationStorage(
        new Map([[legacyPageKey(url), "page"]]),
      );
      const dependencies = {
        ...createInMemoryDependencies(),
        legacyPageMigrationEnabled: "true",
        legacyPageTenantLinks: {
          links: [] as Array<{ tenantId: string; url: string }>,
        },
        legacyPageStorage: new InMemoryMigrationStorage(new Map()),
      };
      await dependencies.users.save({
        id: `super-admin-${testCase.execute}`,
        tenantId: null,
        email: `super-admin-${testCase.execute}@example.invalid`,
        displayName: "Super Administrator",
        passwordHash: await testPasswordHasher.hashPassword("correct-password"),
        isSuperAdmin: true,
        suspended: false,
      });
      dependencies.legacyPageTenantLinks = {
        links: [{ tenantId: "tenant-a", url }],
      };
      dependencies.legacyPageStorage = storage;

      const response = await requestJson(
        createWorkerApp(dependencies),
        migrationPath,
        {
          method: "POST",
          headers: {
            cookie: await login(
              dependencies,
              `super-admin-${testCase.execute}@example.invalid`,
            ),
          },
          body: { execute: testCase.execute },
        },
      );

      expect(response.status).toBe(200);
      expect(storage.writes).toHaveLength(testCase.expectedWrites);
      expect(storage.deletes).toHaveLength(testCase.expectedDeletes);
      expect(storage.objects).toEqual(
        testCase.execute
          ? new Map([[tenantPageKey("tenant-a", url), "page"]])
          : new Map([[legacyPageKey(url), "page"]]),
      );
    },
  );

  it("rejects a non-SuperAdmin Owner before touching either tenant's R2 objects", async () => {
    const url = "https://example.com/tenant-b-page";
    const storage = new InMemoryMigrationStorage(
      new Map([[legacyPageKey(url), "tenant B page"]]),
    );
    const dependencies = {
      ...createInMemoryDependencies(),
      legacyPageMigrationEnabled: "true",
      legacyPageTenantLinks: {
        links: [] as Array<{ tenantId: string; url: string }>,
      },
      legacyPageStorage: new InMemoryMigrationStorage(new Map()),
    };
    await dependencies.tenants.save({
      id: "tenant-a",
      name: "Tenant A",
      suspended: false,
      monthlyAiCapUsdMicros: 1,
      contractEndedAt: null,
    });
    await dependencies.tenants.save({
      id: "tenant-b",
      name: "Tenant B",
      suspended: false,
      monthlyAiCapUsdMicros: 1,
      contractEndedAt: null,
    });
    const owner = {
      id: "tenant-a-owner",
      tenantId: "tenant-a",
      email: "tenant-a-owner@example.invalid",
      displayName: "Tenant A Owner",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
      isSuperAdmin: false,
      suspended: false,
    };
    await dependencies.users.save(owner);
    await dependencies.roles.save({
      id: "tenant-a-owner-role",
      tenantId: "tenant-a",
      name: "Owner",
      isOwner: true,
      grants: [],
    });
    await dependencies.roles.assign(owner.id, "tenant-a-owner-role");
    dependencies.legacyPageTenantLinks = {
      links: [{ tenantId: "tenant-b", url }],
    };
    dependencies.legacyPageStorage = storage;
    const before = new Map(storage.objects);

    const response = await requestJson(
      createWorkerApp(dependencies),
      migrationPath,
      {
        method: "POST",
        headers: { cookie: await login(dependencies, owner.email) },
        body: { execute: true },
      },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "FORBIDDEN", message: "Owner required" },
    });
    expect(storage.writes).toHaveLength(0);
    expect(storage.deletes).toHaveLength(0);
    expect(storage.reads).toHaveLength(0);
    expect(storage.objects).toEqual(before);
  });
});
