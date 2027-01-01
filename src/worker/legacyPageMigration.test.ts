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
const tenant = {
  id: "tenant-1",
  name: "Test tenant",
  suspended: false,
  monthlyAiCapUsdMicros: 50_000_000,
  contractEndedAt: null,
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
const ownerRole = {
  id: "role-owner",
  tenantId: tenant.id,
  name: "Owner",
  isOwner: true,
  grants: [],
};

class InMemoryMigrationStorage {
  readonly writes: Array<{ key: string; value: string }> = [];
  readonly deletes: string[] = [];

  constructor(
    readonly objects: Map<string, string>,
    private readonly failingWrites = new Set<string>(),
  ) {}

  async list(prefix: string) {
    return [...this.objects.keys()].filter((key) => key.startsWith(prefix));
  }

  async get(key: string) {
    return this.objects.get(key) ?? null;
  }

  async put(key: string, value: string) {
    if (this.failingWrites.has(key)) throw new Error(`copy failed: ${key}`);
    this.objects.set(key, value);
    this.writes.push({ key, value });
  }

  async delete(key: string) {
    this.objects.delete(key);
    this.deletes.push(key);
  }
}

const prepared = async (
  legacyPageStorage: InMemoryMigrationStorage,
  links: Array<{ tenantId: string; url: string }>,
  legacyPageMigrationEnabled: string,
) => {
  const dependencies = createInMemoryDependencies();
  await dependencies.tenants.save(tenant);
  await dependencies.users.save({
    ...owner,
    passwordHash: await testPasswordHasher.hashPassword("correct-password"),
  });
  await dependencies.roles.save(ownerRole);
  await dependencies.roles.assign(owner.id, ownerRole.id);
  return {
    ...dependencies,
    legacyPageMigrationEnabled,
    legacyPageTenantLinks: { links },
    legacyPageStorage,
  };
};

const loggedIn = async (dependencies: Awaited<ReturnType<typeof prepared>>) => {
  const response = await requestJson(
    createWorkerApp(dependencies),
    "/api/auth/login",
    {
      method: "POST",
      body: { email: owner.email, password: "correct-password" },
    },
  );
  return cookieFrom(response);
};

describe("legacy page migration HTTP API", () => {
  it("returns 404 and writes nothing when the flag is not exactly true", async () => {
    const cases = ["false", "TRUE", undefined] as const;
    for (const legacyPageMigrationEnabled of cases) {
      const storage = new InMemoryMigrationStorage(
        new Map([[legacyPageKey("https://example.com/page"), "page"]]),
      );
      const dependencies = await prepared(
        storage,
        [{ tenantId: tenant.id, url: "https://example.com/page" }],
        legacyPageMigrationEnabled ?? "",
      );
      const response = await requestJson(
        createWorkerApp(dependencies),
        migrationPath,
        { headers: { cookie: await loggedIn(dependencies) } },
      );
      expect(response.status, legacyPageMigrationEnabled).toBe(404);
      expect(storage.writes).toEqual([]);
      expect(storage.deletes).toEqual([]);
    }
  });

  it("rejects a non-owner with the export route's 403 response", async () => {
    const storage = new InMemoryMigrationStorage(new Map());
    const dependencies = await prepared(storage, [], "true");
    await dependencies.roles.save({
      ...ownerRole,
      id: "role-viewer",
      isOwner: false,
    });
    const viewer = {
      ...owner,
      id: "viewer-1",
      email: "viewer@example.invalid",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
    };
    await dependencies.users.save(viewer);
    await dependencies.roles.assign(viewer.id, "role-viewer");
    const login = await requestJson(
      createWorkerApp(dependencies),
      "/api/auth/login",
      {
        method: "POST",
        body: { email: viewer.email, password: "correct-password" },
      },
    );

    const response = await requestJson(
      createWorkerApp(dependencies),
      migrationPath,
      {
        headers: { cookie: cookieFrom(login) },
      },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "FORBIDDEN", message: "Owner required" },
    });
  });

  it("returns planned moves without writing during the owner dry run", async () => {
    const url = "https://example.com/page";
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
      id: "super-admin-dry-run",
      tenantId: null,
      email: "super-admin-dry-run@example.invalid",
      displayName: "Super Administrator",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
      isSuperAdmin: true,
      suspended: false,
    });
    dependencies.legacyPageTenantLinks = {
      links: [{ tenantId: tenant.id, url }],
    };
    dependencies.legacyPageStorage = storage;

    const response = await requestJson(
      createWorkerApp(dependencies),
      migrationPath,
      {
        headers: {
          cookie: await cookieFrom(
            await requestJson(
              createWorkerApp(dependencies),
              "/api/auth/login",
              {
                method: "POST",
                body: {
                  email: "super-admin-dry-run@example.invalid",
                  password: "correct-password",
                },
              },
            ),
          ),
        },
        method: "POST",
        body: {},
      },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      plannedMoves: [
        {
          from: legacyPageKey(url),
          to: tenantPageKey(tenant.id, url),
          tenantId: tenant.id,
        },
      ],
      unresolved: [],
    });
    expect(storage.writes).toEqual([]);
    expect(storage.deletes).toEqual([]);
  });

  it("executes identified pages, copies ambiguous pages, and reports unresolved pages", async () => {
    const identifiedUrl = "https://example.com/identified";
    const missingUrl = "https://example.com/missing";
    const ambiguousUrl = "https://example.com/ambiguous";
    const storage = new InMemoryMigrationStorage(
      new Map([
        [legacyPageKey(identifiedUrl), "identified page"],
        [legacyPageKey(missingUrl), "missing page"],
        [legacyPageKey(ambiguousUrl), "ambiguous page"],
      ]),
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
      id: "super-admin-execute",
      tenantId: null,
      email: "super-admin-execute@example.invalid",
      displayName: "Super Administrator",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
      isSuperAdmin: true,
      suspended: false,
    });
    dependencies.legacyPageTenantLinks = {
      links: [
        { tenantId: tenant.id, url: identifiedUrl },
        { tenantId: tenant.id, url: ambiguousUrl },
        { tenantId: "tenant-2", url: ambiguousUrl },
      ],
    };
    dependencies.legacyPageStorage = storage;

    const response = await requestJson(
      createWorkerApp(dependencies),
      migrationPath,
      {
        headers: {
          cookie: await cookieFrom(
            await requestJson(
              createWorkerApp(dependencies),
              "/api/auth/login",
              {
                method: "POST",
                body: {
                  email: "super-admin-execute@example.invalid",
                  password: "correct-password",
                },
              },
            ),
          ),
        },
        method: "POST",
        body: { execute: true },
      },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      unresolved: [
        { key: legacyPageKey(missingUrl), reason: "no_tenant_import_run" },
      ],
    });
    expect(storage.objects).toEqual(
      new Map([
        [tenantPageKey(tenant.id, identifiedUrl), "identified page"],
        [legacyPageKey(missingUrl), "missing page"],
        [tenantPageKey(tenant.id, ambiguousUrl), "ambiguous page"],
        [tenantPageKey("tenant-2", ambiguousUrl), "ambiguous page"],
      ]),
    );
    expect(storage.deletes).toEqual([
      legacyPageKey(identifiedUrl),
      legacyPageKey(ambiguousUrl),
    ]);
  });

  it("deletes an unresolved page only when the super administrator names its key", async () => {
    const missingUrl = "https://example.com/named-missing";
    const otherMissingUrl = "https://example.com/unnamed-missing";
    const storage = new InMemoryMigrationStorage(
      new Map([
        [legacyPageKey(missingUrl), "named page"],
        [legacyPageKey(otherMissingUrl), "unnamed page"],
      ]),
    );
    const dependencies = {
      ...createInMemoryDependencies(),
      legacyPageMigrationEnabled: "true",
      legacyPageTenantLinks: {
        links: [] as Array<{ tenantId: string; url: string }>,
      },
      legacyPageStorage: storage,
    };
    await dependencies.users.save({
      id: "super-admin-named-delete",
      tenantId: null,
      email: "super-admin-named-delete@example.invalid",
      displayName: "Super Administrator",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
      isSuperAdmin: true,
      suspended: false,
    });
    const cookie = await cookieFrom(
      await requestJson(createWorkerApp(dependencies), "/api/auth/login", {
        method: "POST",
        body: {
          email: "super-admin-named-delete@example.invalid",
          password: "correct-password",
        },
      }),
    );

    const response = await requestJson(
      createWorkerApp(dependencies),
      migrationPath,
      {
        headers: { cookie },
        method: "POST",
        body: {
          execute: true,
          deleteUnresolvedKeys: [legacyPageKey(missingUrl)],
        },
      },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      deletedUnresolvedKeys: [legacyPageKey(missingUrl)],
      ignoredUnresolvedKeys: [],
      failureCount: 0,
    });
    expect(storage.objects).toEqual(
      new Map([[legacyPageKey(otherMissingUrl), "unnamed page"]]),
    );
  });

  it("continues after a copy failure and returns HTTP 500 with the failure count", async () => {
    const failedUrl = "https://example.com/fails";
    const copiedUrl = "https://example.com/copies";
    const storage = new InMemoryMigrationStorage(
      new Map([
        [legacyPageKey(failedUrl), "failed page"],
        [legacyPageKey(copiedUrl), "copied page"],
      ]),
      new Set([tenantPageKey(tenant.id, failedUrl)]),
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
      id: "super-admin-copy-failure",
      tenantId: null,
      email: "super-admin-copy-failure@example.invalid",
      displayName: "Super Administrator",
      passwordHash: await testPasswordHasher.hashPassword("correct-password"),
      isSuperAdmin: true,
      suspended: false,
    });
    dependencies.legacyPageTenantLinks = {
      links: [
        { tenantId: tenant.id, url: failedUrl },
        { tenantId: tenant.id, url: copiedUrl },
      ],
    };
    dependencies.legacyPageStorage = storage;

    const response = await requestJson(
      createWorkerApp(dependencies),
      migrationPath,
      {
        headers: {
          cookie: await cookieFrom(
            await requestJson(
              createWorkerApp(dependencies),
              "/api/auth/login",
              {
                method: "POST",
                body: {
                  email: "super-admin-copy-failure@example.invalid",
                  password: "correct-password",
                },
              },
            ),
          ),
        },
        method: "POST",
        body: { execute: true },
      },
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ failureCount: 1 });
    expect(storage.objects).toEqual(
      new Map([
        [legacyPageKey(failedUrl), "failed page"],
        [tenantPageKey(tenant.id, copiedUrl), "copied page"],
      ]),
    );
    expect(storage.deletes).toEqual([legacyPageKey(copiedUrl)]);
  });
});
