import { describe, expect, it } from "vitest";
import type { PageStoragePort } from "./adapter-interface/storage/PageStoragePort";
import { runPageKeyMigration } from "./PageKeyMigrationRun";

const tenantId = "tenant-1";
const urlA = "https://www.example.com/a";
const urlB = "https://www.example.com/b?q=1&x=%2F";
const urlC = "https://www.example.org/c";

const legacyPageKey = (url: string) => `pages/${encodeURIComponent(url)}`;
const tenantPageKey = (id: string, url: string) =>
  `tenants/${id}/pages/${encodeURIComponent(url)}`;

const bytesA = new Uint8Array([0, 255, 128, 10, 13, 0xe3, 0x81, 0x82]);
const bytesB = new Uint8Array([1, 2, 3, 254, 0]);

const sources = [{ tenantId, urls: [urlA, urlB, urlC] }];
const dataSources = (records: { tenantId: string; urls: string[] }[]) => ({
  listAll: async () => records,
});

const seedLegacy = {
  [legacyPageKey(urlA)]: bytesA,
  [legacyPageKey(urlB)]: bytesB,
};

type FakeOptions = {
  seed?: Record<string, Uint8Array>;
  failPutKeys?: string[];
  failDeleteKeys?: string[];
};

const createFakePageStorage = (options: FakeOptions = {}) => {
  const objects = new Map<string, Uint8Array>(
    Object.entries(options.seed ?? {}),
  );
  const writes: string[] = [];
  const port: PageStoragePort = {
    list: async (prefix) =>
      [...objects.keys()].filter((key) => key.startsWith(prefix)),
    get: async (key) => objects.get(key) ?? null,
    put: async (key, value) => {
      writes.push(`put ${key}`);
      if (options.failPutKeys?.includes(key))
        throw new Error(`injected put failure for ${key}`);
      objects.set(
        key,
        typeof value === "string"
          ? new TextEncoder().encode(value)
          : new Uint8Array(value),
      );
    },
    delete: async (key) => {
      writes.push(`delete ${key}`);
      if (options.failDeleteKeys?.includes(key))
        throw new Error(`injected delete failure for ${key}`);
      objects.delete(key);
    },
  };
  return { port, objects, writes };
};

const sorted = (values: string[]) => [...values].sort();

describe("runPageKeyMigration", () => {
  it("plans moves and performs no writes when apply is false or omitted", async () => {
    const cases: { label: string; input: { apply: boolean } }[] = [
      { label: "apply false", input: { apply: false } },
      { label: "apply omitted", input: {} as { apply: boolean } },
    ];
    for (const { label, input } of cases) {
      const storage = createFakePageStorage({ seed: seedLegacy });
      const result = await runPageKeyMigration(
        {
          dataSources: dataSources(sources),
          storage: storage.port,
          imports: importedTenantsOnly([tenantId]),
        },
        input,
      );
      expect(result.applied, label).toBe(false);
      expect(result.planned, label).toHaveLength(2);
      expect(result.planned, label).toEqual(
        expect.arrayContaining([
          {
            fromKey: legacyPageKey(urlA),
            toKey: tenantPageKey(tenantId, urlA),
          },
          {
            fromKey: legacyPageKey(urlB),
            toKey: tenantPageKey(tenantId, urlB),
          },
        ]),
      );
      expect(result.copiedKeys, label).toEqual([]);
      expect(result.failures, label).toEqual([]);
      expect(storage.writes, label).toEqual([]);
    }
  });

  it("copies each planned page byte-for-byte, deletes its legacy key after the copy, and skips a URL with no legacy key", async () => {
    const storage = createFakePageStorage({ seed: seedLegacy });
    const result = await runPageKeyMigration(
      {
        dataSources: dataSources(sources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantId]),
      },
      { apply: true },
    );
    expect(result.applied).toBe(true);
    expect(result.planned).toHaveLength(2);
    expect(result.planned).toEqual(
      expect.arrayContaining([
        { fromKey: legacyPageKey(urlA), toKey: tenantPageKey(tenantId, urlA) },
        { fromKey: legacyPageKey(urlB), toKey: tenantPageKey(tenantId, urlB) },
      ]),
    );
    expect(sorted(result.copiedKeys)).toEqual(
      sorted([legacyPageKey(urlA), legacyPageKey(urlB)]),
    );
    expect(result.failures).toEqual([]);

    const moves = [
      { url: urlA, bytes: bytesA },
      { url: urlB, bytes: bytesB },
    ];
    for (const { url, bytes } of moves) {
      expect(storage.objects.get(tenantPageKey(tenantId, url))).toEqual(bytes);
      expect(storage.objects.has(legacyPageKey(url))).toBe(false);
      const putIndex = storage.writes.indexOf(
        `put ${tenantPageKey(tenantId, url)}`,
      );
      const deleteIndex = storage.writes.indexOf(
        `delete ${legacyPageKey(url)}`,
      );
      expect(putIndex, url).toBeGreaterThanOrEqual(0);
      expect(putIndex, url).toBeLessThan(deleteIndex);
    }
    expect(
      storage.writes.filter((write) =>
        write.includes(encodeURIComponent(urlC)),
      ),
    ).toEqual([]);
  });

  it("collects a put failure with its fromKey and message, completes the other moves, and keeps the failed legacy key", async () => {
    const storage = createFakePageStorage({
      seed: seedLegacy,
      failPutKeys: [tenantPageKey(tenantId, urlA)],
    });
    const result = await runPageKeyMigration(
      {
        dataSources: dataSources(sources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantId]),
      },
      { apply: true },
    );
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.fromKey).toBe(legacyPageKey(urlA));
    expect(result.failures[0]?.message).toContain("injected put failure");
    expect(result.copiedKeys).toEqual([legacyPageKey(urlB)]);

    expect(storage.objects.has(tenantPageKey(tenantId, urlA))).toBe(false);
    expect(storage.objects.get(legacyPageKey(urlA))).toEqual(bytesA);
    expect(storage.writes).not.toContain(`delete ${legacyPageKey(urlA)}`);

    expect(storage.objects.get(tenantPageKey(tenantId, urlB))).toEqual(bytesB);
    expect(storage.objects.has(legacyPageKey(urlB))).toBe(false);
  });

  it("collects a delete failure after a successful put and keeps the destination bytes", async () => {
    const storage = createFakePageStorage({
      seed: seedLegacy,
      failDeleteKeys: [legacyPageKey(urlA)],
    });
    const result = await runPageKeyMigration(
      {
        dataSources: dataSources(sources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantId]),
      },
      { apply: true },
    );
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.fromKey).toBe(legacyPageKey(urlA));
    expect(result.failures[0]?.message).toContain("injected delete failure");

    expect(storage.objects.get(tenantPageKey(tenantId, urlA))).toEqual(bytesA);
    expect(storage.objects.get(legacyPageKey(urlA))).toEqual(bytesA);

    expect(storage.objects.get(tenantPageKey(tenantId, urlB))).toEqual(bytesB);
    expect(storage.objects.has(legacyPageKey(urlB))).toBe(false);
  });

  it("does not plan a URL whose tenant key already exists, and a second apply run plans nothing", async () => {
    const storage = createFakePageStorage({
      seed: {
        ...seedLegacy,
        [tenantPageKey(tenantId, urlA)]: bytesA,
      },
    });
    const dryRun = await runPageKeyMigration(
      {
        dataSources: dataSources(sources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantId]),
      },
      { apply: false },
    );
    expect(dryRun.planned).toEqual([
      { fromKey: legacyPageKey(urlB), toKey: tenantPageKey(tenantId, urlB) },
    ]);

    const firstApply = await runPageKeyMigration(
      {
        dataSources: dataSources(sources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantId]),
      },
      { apply: true },
    );
    expect(firstApply.failures).toEqual([]);
    const writesAfterFirst = storage.writes.length;

    const secondApply = await runPageKeyMigration(
      {
        dataSources: dataSources(sources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantId]),
      },
      { apply: true },
    );
    expect(secondApply.planned).toEqual([]);
    expect(secondApply.copiedKeys).toEqual([]);
    expect(secondApply.failures).toEqual([]);
    expect(storage.writes.length).toBe(writesAfterFirst);
  });

  it("plans the sourceUrl move for a data source with no urls, and no duplicate move when urls already hold it", async () => {
    const legacyOnlySourceUrl = urlC;
    const cases: {
      label: string;
      source: { tenantId: string; urls: string[]; sourceUrl?: string };
      expectedPlanned: { fromKey: string; toKey: string }[];
    }[] = [
      {
        label: "urls empty and sourceUrl set",
        source: { tenantId, urls: [], sourceUrl: legacyOnlySourceUrl },
        expectedPlanned: [
          {
            fromKey: legacyPageKey(legacyOnlySourceUrl),
            toKey: tenantPageKey(tenantId, legacyOnlySourceUrl),
          },
        ],
      },
      {
        label: "urls holds the sourceUrl",
        source: {
          tenantId,
          urls: [legacyOnlySourceUrl],
          sourceUrl: legacyOnlySourceUrl,
        },
        expectedPlanned: [
          {
            fromKey: legacyPageKey(legacyOnlySourceUrl),
            toKey: tenantPageKey(tenantId, legacyOnlySourceUrl),
          },
        ],
      },
      {
        label: "urls empty and sourceUrl absent",
        source: { tenantId, urls: [] },
        expectedPlanned: [],
      },
    ];
    for (const { label, source, expectedPlanned } of cases) {
      const storage = createFakePageStorage({
        seed: { [legacyPageKey(legacyOnlySourceUrl)]: bytesA },
      });
      const dataSourcesWithSourceUrl = {
        listAll: async () => [source],
      };
      const result = await runPageKeyMigration(
        {
          dataSources: dataSourcesWithSourceUrl,
          storage: storage.port,
          imports: importedTenantsOnly([tenantId]),
        },
        { apply: false },
      );
      expect(result.planned, label).toEqual(expectedPlanned);
    }
  });
});

describe("runPageKeyMigration with a legacy key shared by two tenants", () => {
  const sharedUrl = "https://www.example.com/shared?q=1";
  const legacySharedKey = legacyPageKey(sharedUrl);
  const tenantAId = "tenant-a";
  const tenantBId = "tenant-b";
  const tenantAKey = tenantPageKey(tenantAId, sharedUrl);
  const tenantBKey = tenantPageKey(tenantBId, sharedUrl);
  const sharedSources = [
    { tenantId: tenantAId, urls: [sharedUrl] },
    { tenantId: tenantBId, urls: [sharedUrl] },
  ];
  const sharedSeed = { [legacySharedKey]: bytesA };

  it("copies the shared legacy page to both tenants with the same bytes and deletes the legacy key only after both copies succeed", async () => {
    const storage = createFakePageStorage({ seed: sharedSeed });
    const result = await runPageKeyMigration(
      {
        dataSources: dataSources(sharedSources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantAId, tenantBId]),
      },
      { apply: true },
    );
    expect(result.applied).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.copiedKeys).toEqual([legacySharedKey]);
    expect(storage.objects.get(tenantAKey)).toEqual(bytesA);
    expect(storage.objects.get(tenantBKey)).toEqual(bytesA);
    const deleteIndex = storage.writes.indexOf(`delete ${legacySharedKey}`);
    expect(deleteIndex).toBeGreaterThan(
      storage.writes.indexOf(`put ${tenantAKey}`),
    );
    expect(deleteIndex).toBeGreaterThan(
      storage.writes.indexOf(`put ${tenantBKey}`),
    );
    expect(storage.objects.has(legacySharedKey)).toBe(false);
  });

  it("keeps the legacy key and reports one failure when the copy to the second tenant fails", async () => {
    const storage = createFakePageStorage({
      seed: sharedSeed,
      failPutKeys: [tenantBKey],
    });
    const result = await runPageKeyMigration(
      {
        dataSources: dataSources(sharedSources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantAId, tenantBId]),
      },
      { apply: true },
    );
    expect(storage.objects.has(legacySharedKey)).toBe(true);
    expect(result.copiedKeys).not.toContain(legacySharedKey);
    expect(result.failures).toEqual([
      {
        fromKey: legacySharedKey,
        message: expect.stringContaining(
          `injected put failure for ${tenantBKey}`,
        ),
      },
    ]);
  });

  it("lists a legacy page whose URL no data source registers as unmapped and never copies or deletes it", async () => {
    const orphanUrl = "https://www.example.net/orphan";
    const orphanKey = legacyPageKey(orphanUrl);
    const orphanBytes = new Uint8Array([9, 8, 7]);
    const cases: { label: string; input: { apply: boolean } }[] = [
      { label: "apply true", input: { apply: true } },
      { label: "apply false", input: { apply: false } },
    ];
    for (const { label, input } of cases) {
      const storage = createFakePageStorage({
        seed: { [legacyPageKey(urlA)]: bytesA, [orphanKey]: orphanBytes },
      });
      const result = await runPageKeyMigration(
        {
          dataSources: dataSources([{ tenantId, urls: [urlA] }]),
          storage: storage.port,
          imports: importedTenantsOnly([tenantId]),
        },
        input,
      );
      expect(result.unmapped, label).toEqual([orphanKey]);
      expect(
        result.planned.map((move) => move.fromKey),
        label,
      ).not.toContain(orphanKey);
      expect(storage.objects.get(orphanKey), label).toEqual(orphanBytes);
      expect(
        storage.writes.filter((write) => write.includes(orphanKey)),
        label,
      ).toEqual([]);
      if (!input.apply) expect(storage.writes, label).toEqual([]);
    }
  });

  it("dry run plans one move per tenant and URL pair and performs no put or delete", async () => {
    const storage = createFakePageStorage({ seed: sharedSeed });
    const result = await runPageKeyMigration(
      {
        dataSources: dataSources(sharedSources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantAId, tenantBId]),
      },
      { apply: false },
    );
    expect(result.applied).toBe(false);
    expect(result.planned).toHaveLength(2);
    expect(result.planned).toEqual(
      expect.arrayContaining([
        { fromKey: legacySharedKey, toKey: tenantAKey },
        { fromKey: legacySharedKey, toKey: tenantBKey },
      ]),
    );
    expect(result.copiedKeys).toEqual([]);
    expect(result.failures).toEqual([]);
    expect(storage.writes).toEqual([]);
  });
});

const importedTenantsOnly = (tenantIds: string[]) => ({
  latestImportId: async (tenantId: string) =>
    tenantIds.includes(tenantId) ? `import-of-${tenantId}` : null,
});

describe("runPageKeyMigration scoped to tenants that have import records", () => {
  const sharedUrl = "https://www.example.com/shared?q=1";
  const legacySharedKey = legacyPageKey(sharedUrl);
  const tenantAId = "tenant-a";
  const tenantBId = "tenant-b";
  const tenantAKey = tenantPageKey(tenantAId, sharedUrl);
  const tenantBKey = tenantPageKey(tenantBId, sharedUrl);
  const sharedSources = [
    { tenantId: tenantAId, urls: [sharedUrl] },
    { tenantId: tenantBId, urls: [sharedUrl] },
  ];

  it("migrates a shared legacy page only to the tenant with an import record and deletes the legacy key after that copy", async () => {
    const storage = createFakePageStorage({
      seed: { [legacySharedKey]: bytesA },
    });
    const result = await runPageKeyMigration(
      {
        dataSources: dataSources(sharedSources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantAId]),
      },
      { apply: true },
    );
    expect(result.planned).toEqual([
      { fromKey: legacySharedKey, toKey: tenantAKey },
    ]);
    expect(result.failures).toEqual([]);
    expect(result.copiedKeys).toEqual([legacySharedKey]);
    expect(storage.objects.get(tenantAKey)).toEqual(bytesA);
    expect(storage.objects.has(tenantBKey)).toBe(false);
    expect(storage.writes).not.toContain(`put ${tenantBKey}`);
    expect(storage.objects.has(legacySharedKey)).toBe(false);
  });

  it("dry run plans only the (tenant, URL) pair that has an import record and performs no put or delete", async () => {
    const storage = createFakePageStorage({
      seed: { [legacySharedKey]: bytesA },
    });
    const result = await runPageKeyMigration(
      {
        dataSources: dataSources(sharedSources),
        storage: storage.port,
        imports: importedTenantsOnly([tenantAId]),
      },
      { apply: false },
    );
    expect(result.applied).toBe(false);
    expect(result.planned).toEqual([
      { fromKey: legacySharedKey, toKey: tenantAKey },
    ]);
    expect(storage.writes).toEqual([]);
  });

  it("reports a legacy key whose imported tenant destinations already exist in alreadyMigrated, not in unmapped, and neither copies nor deletes it", async () => {
    const storage = createFakePageStorage({
      seed: {
        [legacyPageKey(urlA)]: bytesA,
        [tenantPageKey(tenantId, urlA)]: bytesA,
      },
    });
    const result = await runPageKeyMigration(
      {
        dataSources: dataSources([{ tenantId, urls: [urlA] }]),
        storage: storage.port,
        imports: importedTenantsOnly([tenantId]),
      },
      { apply: true },
    );
    expect(result.alreadyMigrated).toEqual([legacyPageKey(urlA)]);
    expect(result.unmapped).not.toContain(legacyPageKey(urlA));
    expect(storage.writes).toEqual([]);
    expect(storage.objects.get(legacyPageKey(urlA))).toEqual(bytesA);
  });
});
