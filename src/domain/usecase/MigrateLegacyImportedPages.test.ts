import { describe, expect, it } from "vitest";
import type { TenantRecord } from "./adapter-interface/repository/TenantRepository";
import { deleteExpiredTenantData } from "./DeleteExpiredTenantData";
import { migrateLegacyImportedPages } from "./MigrateLegacyImportedPages";

type PageTenantLink = { tenantId: string; url: string };

class InMemoryPageStorage {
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

class InMemoryImportRunRecords {
  constructor(readonly links: PageTenantLink[]) {}

  async listPageTenantLinks() {
    return [...this.links];
  }
}

const legacyPageKey = (url: string) => `pages/${encodeURIComponent(url)}`;
const tenantPageKey = (tenantId: string, url: string) =>
  `tenants/${tenantId}/${legacyPageKey(url)}`;

const dependencies = (
  storage: InMemoryPageStorage,
  links: PageTenantLink[],
) => ({
  storage,
  importRuns: new InMemoryImportRunRecords(links),
});

describe("migrateLegacyImportedPages", () => {
  it("copies one legacy page to each tenant and deletes the old key after all copies (C3)", async () => {
    const url = "https://example.com/shared-by-two-tenants";
    const oldKey = legacyPageKey(url);
    const storage = new InMemoryPageStorage(new Map([[oldKey, "shared page"]]));

    const result = await migrateLegacyImportedPages(
      dependencies(storage, [
        { tenantId: "tenant-1", url },
        { tenantId: "tenant-2", url },
      ]),
      { execution: "execute" },
    );

    expect(result.unresolved).toEqual([]);
    expect(storage.objects).toEqual(
      new Map([
        [tenantPageKey("tenant-1", url), "shared page"],
        [tenantPageKey("tenant-2", url), "shared page"],
      ]),
    );
    expect(storage.deletes).toEqual([oldKey]);
  });

  it("keeps an unlinked legacy page and reports its unresolved key and reason (C4)", async () => {
    const url = "https://example.com/unlinked";
    const oldKey = legacyPageKey(url);
    const storage = new InMemoryPageStorage(
      new Map([[oldKey, "unlinked page"]]),
    );

    const result = await migrateLegacyImportedPages(dependencies(storage, []), {
      execution: "execute",
    });

    expect(storage.objects).toEqual(new Map([[oldKey, "unlinked page"]]));
    expect(result.unresolved).toEqual([
      { key: oldKey, reason: "no_tenant_import_run" },
    ]);
  });

  it("moves a single-URL page for one tenant and removes its legacy key (C5)", async () => {
    const url = "https://example.com/single-url";
    const oldKey = legacyPageKey(url);
    const storage = new InMemoryPageStorage(new Map([[oldKey, "single page"]]));

    const result = await migrateLegacyImportedPages(
      dependencies(storage, [{ tenantId: "tenant-1", url }]),
      { execution: "execute" },
    );

    expect(result.unresolved).toEqual([]);
    expect(storage.objects).toEqual(
      new Map([[tenantPageKey("tenant-1", url), "single page"]]),
    );
    expect(storage.deletes).toEqual([oldKey]);
  });

  it("moves pages with one or multiple tenant import-run links", async () => {
    const identifiedUrl = "https://example.com/identified";
    const missingUrl = "https://example.com/missing";
    const ambiguousUrl = "https://example.com/ambiguous";
    const storage = new InMemoryPageStorage(
      new Map([
        [legacyPageKey(identifiedUrl), "identified page"],
        [legacyPageKey(missingUrl), "missing page"],
        [legacyPageKey(ambiguousUrl), "ambiguous page"],
      ]),
    );

    const result = await migrateLegacyImportedPages(
      dependencies(storage, [
        { tenantId: "tenant-1", url: identifiedUrl },
        { tenantId: "tenant-1", url: ambiguousUrl },
        { tenantId: "tenant-2", url: ambiguousUrl },
      ]),
      { execution: "execute" },
    );

    expect(result.plannedMoves).toEqual([
      {
        from: legacyPageKey(identifiedUrl),
        to: tenantPageKey("tenant-1", identifiedUrl),
        tenantId: "tenant-1",
        url: identifiedUrl,
      },
      {
        from: legacyPageKey(ambiguousUrl),
        to: tenantPageKey("tenant-1", ambiguousUrl),
        tenantId: "tenant-1",
        url: ambiguousUrl,
      },
      {
        from: legacyPageKey(ambiguousUrl),
        to: tenantPageKey("tenant-2", ambiguousUrl),
        tenantId: "tenant-2",
        url: ambiguousUrl,
      },
    ]);
    expect(result.unresolved).toEqual([
      { key: legacyPageKey(missingUrl), reason: "no_tenant_import_run" },
    ]);
    expect(storage.objects).toEqual(
      new Map([
        [tenantPageKey("tenant-1", identifiedUrl), "identified page"],
        [legacyPageKey(missingUrl), "missing page"],
        [tenantPageKey("tenant-1", ambiguousUrl), "ambiguous page"],
        [tenantPageKey("tenant-2", ambiguousUrl), "ambiguous page"],
      ]),
    );
    expect(storage.deletes).toEqual([
      legacyPageKey(identifiedUrl),
      legacyPageKey(ambiguousUrl),
    ]);
  });

  it("copies a multi-tenant page while leaving an unresolved page in place", async () => {
    const sharedUrl = "https://example.com/shared";
    const unresolvedUrl = "https://example.com/unresolved";
    const sharedKey = legacyPageKey(sharedUrl);
    const unresolvedKey = legacyPageKey(unresolvedUrl);
    const storage = new InMemoryPageStorage(
      new Map([
        [sharedKey, "shared page"],
        [unresolvedKey, "unresolved page"],
      ]),
    );

    const result = await migrateLegacyImportedPages(
      dependencies(storage, [
        { tenantId: "tenant-1", url: sharedUrl },
        { tenantId: "tenant-2", url: sharedUrl },
      ]),
      { execution: "execute" },
    );

    expect(result.unresolved).toEqual([
      { key: unresolvedKey, reason: "no_tenant_import_run" },
    ]);
    expect(storage.objects).toEqual(
      new Map([
        [tenantPageKey("tenant-1", sharedUrl), "shared page"],
        [tenantPageKey("tenant-2", sharedUrl), "shared page"],
        [unresolvedKey, "unresolved page"],
      ]),
    );
    expect(storage.deletes).toEqual([sharedKey]);
  });

  it("continues copying after one copy failure and throws all collected failures", async () => {
    const failedUrl = "https://example.com/fails";
    const copiedUrl = "https://example.com/copies";
    const failedKey = tenantPageKey("tenant-1", failedUrl);
    const storage = new InMemoryPageStorage(
      new Map([
        [legacyPageKey(failedUrl), "failed page"],
        [legacyPageKey(copiedUrl), "copied page"],
      ]),
      new Set([failedKey]),
    );

    await expect(
      migrateLegacyImportedPages(
        dependencies(storage, [
          { tenantId: "tenant-1", url: failedUrl },
          { tenantId: "tenant-2", url: copiedUrl },
        ]),
        { execution: "execute" },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof AggregateError &&
        error.errors.length === 1 &&
        error.errors[0] instanceof Error &&
        error.errors[0].message.includes(failedKey)
      );
    });
    expect(storage.objects).toEqual(
      new Map([
        [legacyPageKey(failedUrl), "failed page"],
        [tenantPageKey("tenant-2", copiedUrl), "copied page"],
      ]),
    );
    expect(storage.deletes).toEqual([legacyPageKey(copiedUrl)]);
  });

  it("deletes only the unresolved keys that the operator names, and reports named keys that are not unresolved", async () => {
    const unresolvedNamed = "https://example.com/no-tenant-named";
    const unresolvedKept = "https://example.com/no-tenant-kept";
    const identified = "https://example.com/identified";
    const namedButIdentified = legacyPageKey(identified);
    const storage = new InMemoryPageStorage(
      new Map([
        [legacyPageKey(unresolvedNamed), "orphan named"],
        [legacyPageKey(unresolvedKept), "orphan kept"],
        [legacyPageKey(identified), "identified"],
      ]),
    );

    const result = await migrateLegacyImportedPages(
      dependencies(storage, [{ tenantId: "tenant-1", url: identified }]),
      {
        execution: "execute",
        deleteUnresolvedKeys: [
          legacyPageKey(unresolvedNamed),
          namedButIdentified,
          legacyPageKey(unresolvedNamed),
        ],
      },
    );

    expect(result.unresolved.map((page) => page.key)).toEqual([
      legacyPageKey(unresolvedNamed),
      legacyPageKey(unresolvedKept),
    ]);
    expect(result.deletedUnresolvedKeys).toEqual([
      legacyPageKey(unresolvedNamed),
    ]);
    expect(result.ignoredUnresolvedKeys).toEqual([namedButIdentified]);
    expect(storage.objects).toEqual(
      new Map([
        [legacyPageKey(unresolvedKept), "orphan kept"],
        [tenantPageKey("tenant-1", identified), "identified"],
      ]),
    );
  });

  it("deletes no unresolved key during a dry run even when keys are named", async () => {
    const url = "https://example.com/orphan-dry-run";
    const storage = new InMemoryPageStorage(
      new Map([[legacyPageKey(url), "orphan"]]),
    );

    const result = await migrateLegacyImportedPages(dependencies(storage, []), {
      deleteUnresolvedKeys: [legacyPageKey(url)],
    });

    expect(result.deletedUnresolvedKeys).toEqual([]);
    expect(storage.deletes).toEqual([]);
    expect(storage.objects).toEqual(new Map([[legacyPageKey(url), "orphan"]]));
  });

  it("defaults to a dry run when execution opt-in is absent or empty", async () => {
    const url = "https://example.com/dry-run";
    const cases = [{}, { execution: "" }] as const;
    for (const options of cases) {
      const storage = new InMemoryPageStorage(
        new Map([[legacyPageKey(url), "page"]]),
      );

      const result = await migrateLegacyImportedPages(
        dependencies(storage, [{ tenantId: "tenant-1", url }]),
        options,
      );

      expect(result.plannedMoves).toEqual([
        {
          from: legacyPageKey(url),
          to: tenantPageKey("tenant-1", url),
          tenantId: "tenant-1",
          url,
        },
      ]);
      expect(storage.writes).toEqual([]);
      expect(storage.deletes).toEqual([]);
      expect(storage.objects).toEqual(new Map([[legacyPageKey(url), "page"]]));
    }
  });

  it("lets daily deletion remove moved pages after tenant retention expires", async () => {
    const url = "https://example.com/expired";
    const storage = new InMemoryPageStorage(
      new Map([[legacyPageKey(url), "page"]]),
    );
    const tenant = (id: string): TenantRecord => ({
      id,
      name: "Example tenant",
      suspended: false,
      monthlyAiCapUsdMicros: 1,
      contractEndedAt: "2026-01-01T00:00:00.000Z",
    });
    const tenantFiles = {
      async deleteTenantFiles(tenantId: string) {
        const prefix = `tenants/${tenantId}/`;
        const keys = await storage.list(prefix);
        for (const key of keys) await storage.delete(key);
        return keys.length;
      },
    };

    await migrateLegacyImportedPages(
      dependencies(storage, [{ tenantId: "tenant-1", url }]),
      { execution: "execute" },
    );
    const result = await deleteExpiredTenantData(
      {
        tenants: {
          async save() {},
          async findById() {
            return tenant("tenant-1");
          },
          async list() {
            return [tenant("tenant-1")];
          },
        },
        tenantData: {
          async exportTables() {
            return [];
          },
          async deleteTenantData() {},
        },
        tenantFiles,
      },
      "2026-04-03T00:00:00.000Z",
    );

    expect(result.deletedTenantIds).toEqual(["tenant-1"]);
    expect(storage.objects).toEqual(new Map());
  });
});
