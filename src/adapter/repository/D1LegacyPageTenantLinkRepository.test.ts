import { describe, expect, it } from "vitest";
import { migrateLegacyImportedPages } from "../../domain/usecase/MigrateLegacyImportedPages";
import { D1LegacyPageTenantLinkRepository } from "./D1LegacyPageTenantLinkRepository";

const legacyPageKey = (url: string) => `pages/${encodeURIComponent(url)}`;

class InMemoryD1Database {
  constructor(
    private readonly rows: Array<{
      tenant_id: string;
      source_url: string;
      urls_json?: string;
    }>,
    private readonly failure: Error | null = null,
  ) {}

  prepare() {
    return {
      bind: () => ({
        all: async <T>() => {
          if (this.failure) throw this.failure;
          return { results: this.rows as T[] };
        },
      }),
    };
  }
}

describe("D1LegacyPageTenantLinkRepository", () => {
  it("moves every page URL from a two-URL import to the tenant prefix (C2)", async () => {
    const firstUrl = "https://example.com/first";
    const secondUrl = "https://example.com/second";
    const legacyPageStorage = new Map([
      [legacyPageKey(firstUrl), "first page"],
      [legacyPageKey(secondUrl), "second page"],
    ]);
    const repository = new D1LegacyPageTenantLinkRepository(
      new InMemoryD1Database([
        {
          tenant_id: "tenant-1",
          source_url: firstUrl,
          urls_json: JSON.stringify([firstUrl, secondUrl]),
        },
      ]) as unknown as D1Database,
    );

    const result = await migrateLegacyImportedPages(
      {
        importRuns: repository,
        storage: {
          async list(prefix: string) {
            return [...legacyPageStorage.keys()].filter((key) =>
              key.startsWith(prefix),
            );
          },
          async get(key: string) {
            return legacyPageStorage.get(key) ?? null;
          },
          async put(key: string, value: string) {
            legacyPageStorage.set(key, value);
          },
          async delete(key: string) {
            legacyPageStorage.delete(key);
          },
        },
      },
      { execution: "execute" },
    );

    expect(result.unresolved).toEqual([]);
    expect(
      legacyPageStorage.get(`tenants/tenant-1/${legacyPageKey(secondUrl)}`),
    ).toBe("second page");
    expect(legacyPageStorage.has(legacyPageKey(secondUrl))).toBe(false);
  });

  it("maps legacy page keys to every linked tenant", async () => {
    const cases = [
      {
        name: "URL with no import-run records",
        rows: [],
        urls: ["https://example.com/without-import-run"],
        expected: new Map([
          [legacyPageKey("https://example.com/without-import-run"), new Set()],
        ]),
      },
      {
        name: "URL with two tenant ids",
        rows: [
          { tenant_id: "tenant-1", source_url: "https://example.com/shared" },
          { tenant_id: "tenant-2", source_url: "https://example.com/shared" },
        ],
        urls: ["https://example.com/shared"],
        expected: new Map([
          [
            legacyPageKey("https://example.com/shared"),
            new Set(["tenant-1", "tenant-2"]),
          ],
        ]),
      },
    ] as const;

    for (const testCase of cases) {
      const repository = new D1LegacyPageTenantLinkRepository(
        new InMemoryD1Database(testCase.rows) as unknown as D1Database,
      );
      const result = await repository.listTenantIdsByLegacyPageKeys(
        testCase.urls.map(legacyPageKey),
      );
      expect(result, testCase.name).toEqual(testCase.expected);
    }
  });

  it("propagates a D1 binding error", async () => {
    const failure = new Error("D1 unavailable");
    const repository = new D1LegacyPageTenantLinkRepository(
      new InMemoryD1Database([], failure) as unknown as D1Database,
    );

    await expect(
      repository.listTenantIdsByLegacyPageKeys([
        legacyPageKey("https://example.com/page"),
      ]),
    ).rejects.toBe(failure);
  });
});
