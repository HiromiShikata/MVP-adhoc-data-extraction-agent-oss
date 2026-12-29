import { describe, expect, it } from "vitest";
import {
  executePageKeyMigration,
  planPageKeyMigration,
} from "./pageKeyMigration";

const legacyKey = (url: string) => `pages/${encodeURIComponent(url)}`;
const tenantKey = (tenantId: string, url: string) =>
  `tenants/${tenantId}/pages/${encodeURIComponent(url)}`;

const urlA = "https://www.example.com/a";
const urlB = "https://www.example.com/b?q=1 2";
const urlC = "https://www.example-brand.test/store-a/";

class InMemoryObjectStorage {
  readonly objects = new Map<string, string>();
  readonly writes: string[] = [];
  readonly deleted: string[] = [];
  readonly failingPutKeys = new Set<string>();
  async get(key: string): Promise<string | null> {
    return this.objects.get(key) ?? null;
  }
  async put(key: string, value: string): Promise<void> {
    if (this.failingPutKeys.has(key)) throw new Error(`put failed for ${key}`);
    this.writes.push(key);
    this.objects.set(key, value);
  }
  async delete(key: string): Promise<void> {
    this.deleted.push(key);
    this.objects.delete(key);
  }
}

const storageWithLegacyPages = (urls: string[]) => {
  const storage = new InMemoryObjectStorage();
  for (const url of urls) storage.objects.set(legacyKey(url), `body of ${url}`);
  return storage;
};

const movesFor = (urls: string[], tenantId: string) =>
  urls.map((url) => ({
    fromKey: legacyKey(url),
    toKey: tenantKey(tenantId, url),
  }));

describe("planPageKeyMigration", () => {
  it("plans moves only for legacy keys that are stored and not yet tenant-scoped", () => {
    const cases = [
      {
        name: "legacy key stored for a tenant URL",
        dataSources: [{ tenantId: "tenant-1", urls: [urlA] }],
        storedKeys: [legacyKey(urlA)],
        expected: movesFor([urlA], "tenant-1"),
      },
      {
        name: "tenant-scoped key already present",
        dataSources: [{ tenantId: "tenant-1", urls: [urlA] }],
        storedKeys: [legacyKey(urlA), tenantKey("tenant-1", urlA)],
        expected: [],
      },
      {
        name: "only the tenant-scoped key present",
        dataSources: [{ tenantId: "tenant-1", urls: [urlA] }],
        storedKeys: [tenantKey("tenant-1", urlA)],
        expected: [],
      },
      {
        name: "legacy key not stored",
        dataSources: [{ tenantId: "tenant-1", urls: [urlA] }],
        storedKeys: [],
        expected: [],
      },
      {
        name: "two tenants with their own URLs",
        dataSources: [
          { tenantId: "tenant-1", urls: [urlA] },
          { tenantId: "tenant-2", urls: [urlB, urlC] },
        ],
        storedKeys: [legacyKey(urlA), legacyKey(urlB), legacyKey(urlC)],
        expected: [
          ...movesFor([urlA], "tenant-1"),
          ...movesFor([urlB, urlC], "tenant-2"),
        ],
      },
    ];
    for (const testCase of cases) {
      expect(
        planPageKeyMigration({
          dataSources: testCase.dataSources,
          storedKeys: testCase.storedKeys,
        }),
        testCase.name,
      ).toEqual(testCase.expected);
    }
  });
});

describe("executePageKeyMigration", () => {
  it("is a dry run by default and writes and deletes nothing", async () => {
    const storage = storageWithLegacyPages([urlA, urlB]);
    const before = new Map(storage.objects);
    const result = await executePageKeyMigration({
      storage,
      moves: [...movesFor([urlA], "tenant-1"), ...movesFor([urlB], "tenant-1")],
    });
    expect(result).toEqual({ applied: false, copiedKeys: [], failures: [] });
    expect(storage.writes).toEqual([]);
    expect(storage.deleted).toEqual([]);
    expect(storage.objects).toEqual(before);
  });

  it("copies every object to its tenant key and deletes the old key when apply is set", async () => {
    const storage = storageWithLegacyPages([urlA, urlB]);
    const moves = [
      ...movesFor([urlA], "tenant-1"),
      ...movesFor([urlB], "tenant-1"),
    ];
    const result = await executePageKeyMigration({
      storage,
      moves,
      apply: true,
    });
    expect(result).toEqual({
      applied: true,
      copiedKeys: moves.map((move) => move.fromKey),
      failures: [],
    });
    expect(storage.objects.get(tenantKey("tenant-1", urlA))).toBe(
      `body of ${urlA}`,
    );
    expect(storage.objects.get(tenantKey("tenant-1", urlB))).toBe(
      `body of ${urlB}`,
    );
    for (const move of moves) {
      expect(storage.objects.has(move.fromKey)).toBe(false);
    }
  });

  it("collects every failed copy, keeps the old key of each failure, and continues with the rest", async () => {
    const cases = [
      {
        name: "one failing copy",
        failingPutUrls: [urlB],
        missingUrls: [],
        failedUrls: [urlB],
      },
      {
        name: "two failing copies",
        failingPutUrls: [urlA, urlC],
        missingUrls: [],
        failedUrls: [urlA, urlC],
      },
      {
        name: "source object missing",
        failingPutUrls: [],
        missingUrls: [urlC],
        failedUrls: [urlC],
      },
    ];
    for (const testCase of cases) {
      const storage = storageWithLegacyPages([urlA, urlB, urlC]);
      for (const url of testCase.failingPutUrls)
        storage.failingPutKeys.add(tenantKey("tenant-1", url));
      for (const url of testCase.missingUrls)
        storage.objects.delete(legacyKey(url));
      const moves = movesFor([urlA, urlB, urlC], "tenant-1");
      const result = await executePageKeyMigration({
        storage,
        moves,
        apply: true,
      });
      const copiedUrls = [urlA, urlB, urlC].filter(
        (url) => !testCase.failedUrls.includes(url),
      );
      expect(result.applied, testCase.name).toBe(true);
      expect(
        result.failures.map((failure) => failure.fromKey),
        testCase.name,
      ).toEqual(testCase.failedUrls.map(legacyKey));
      expect(result.copiedKeys, testCase.name).toEqual(
        copiedUrls.map(legacyKey),
      );
      for (const url of testCase.failedUrls) {
        expect(storage.deleted, testCase.name).not.toContain(legacyKey(url));
        expect(
          storage.objects.has(tenantKey("tenant-1", url)),
          testCase.name,
        ).toBe(false);
      }
      for (const url of copiedUrls) {
        expect(storage.objects.has(legacyKey(url)), testCase.name).toBe(false);
        expect(
          storage.objects.has(tenantKey("tenant-1", url)),
          testCase.name,
        ).toBe(true);
      }
    }
  });
});
