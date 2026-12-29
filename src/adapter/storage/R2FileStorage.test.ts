import { describe, expect, it } from "vitest";
import { R2FileStorage } from "./R2FileStorage";

const pageSize = 2;

type StoredObject = { bytes: Uint8Array };

type FakeBucketOptions = {
  failGetWith?: Error;
  failPutWith?: Error;
  failDeleteWith?: Error;
};

const createFakeBucket = (
  seed: Record<string, string | Uint8Array> = {},
  options: FakeBucketOptions = {},
) => {
  const objects = new Map<string, StoredObject>();
  const toBytes = (value: string | Uint8Array) =>
    typeof value === "string"
      ? new TextEncoder().encode(value)
      : new Uint8Array(value);
  for (const [key, value] of Object.entries(seed))
    objects.set(key, { bytes: toBytes(value) });

  const bucket = {
    put: async (key: string, value: string | Uint8Array) => {
      if (options.failPutWith) throw options.failPutWith;
      objects.set(key, { bytes: toBytes(value) });
    },
    get: async (key: string) => {
      if (options.failGetWith) throw options.failGetWith;
      const stored = objects.get(key);
      if (!stored) return null;
      return {
        arrayBuffer: async () =>
          stored.bytes.buffer.slice(
            stored.bytes.byteOffset,
            stored.bytes.byteOffset + stored.bytes.byteLength,
          ),
      };
    },
    delete: async (key: string) => {
      if (options.failDeleteWith) throw options.failDeleteWith;
      objects.delete(key);
    },
    list: async (options: { prefix?: string; cursor?: string } = {}) => {
      const prefix = options.prefix ?? "";
      const matching = [...objects.keys()]
        .filter((key) => key.startsWith(prefix))
        .sort();
      const start = options.cursor === undefined ? 0 : Number(options.cursor);
      const page = matching.slice(start, start + pageSize);
      const next = start + pageSize;
      const truncated = next < matching.length;
      return {
        objects: page.map((key) => ({ key })),
        truncated,
        cursor: truncated ? String(next) : undefined,
      };
    },
  };
  return { bucket, objects };
};

const createStorage = (
  seed?: Record<string, string | Uint8Array>,
  options?: FakeBucketOptions,
) => {
  const fake = createFakeBucket(seed, options);
  const storage = new R2FileStorage(fake.bucket as unknown as R2Bucket);
  return { storage, objects: fake.objects };
};

describe("R2FileStorage", () => {
  it("list returns every key under the prefix across all pages and no key outside it", async () => {
    const seed = {
      "pages/a": "1",
      "pages/b": "2",
      "pages/c": "3",
      "pages/d": "4",
      "pages/e": "5",
      "tenants/t1/pages/a": "6",
      "pages-other/a": "7",
    };
    const cases: { label: string; prefix: string; expected: string[] }[] = [
      {
        label: "pages/ spans three pages of size two",
        prefix: "pages/",
        expected: ["pages/a", "pages/b", "pages/c", "pages/d", "pages/e"],
      },
      {
        label: "tenants/ prefix matches one key",
        prefix: "tenants/",
        expected: ["tenants/t1/pages/a"],
      },
      {
        label: "prefix with no matching key",
        prefix: "missing/",
        expected: [],
      },
    ];
    for (const { label, prefix, expected } of cases) {
      const { storage } = createStorage(seed);
      const keys = await storage.list(prefix);
      expect([...keys].sort(), label).toEqual([...expected].sort());
    }
  });

  it("get returns the stored bytes as a Uint8Array and null for a missing key", async () => {
    const bytes = new Uint8Array([0, 255, 128, 10, 13, 0xe3, 0x81, 0x82]);
    const { storage } = createStorage({ "pages/x": bytes });
    const found = await storage.get("pages/x");
    expect(found).toBeInstanceOf(Uint8Array);
    expect(found).toEqual(bytes);
    await expect(storage.get("pages/missing")).resolves.toBeNull();
  });

  it("put stores a string as its UTF-8 bytes and a Uint8Array as the same bytes", async () => {
    const text = "こんにちは <html></html>";
    const binary = new Uint8Array([1, 2, 3, 254, 0]);
    const cases: {
      label: string;
      value: string | Uint8Array;
      expected: Uint8Array;
    }[] = [
      {
        label: "string value",
        value: text,
        expected: new TextEncoder().encode(text),
      },
      { label: "Uint8Array value", value: binary, expected: binary },
    ];
    for (const { label, value, expected } of cases) {
      const { storage } = createStorage();
      await storage.put("pages/k", value, "text/html; charset=utf-8");
      await expect(storage.get("pages/k"), label).resolves.toEqual(expected);
    }
  });

  it("delete removes the key so a subsequent get returns null", async () => {
    const { storage } = createStorage({ "pages/k": "value" });
    await expect(storage.get("pages/k")).resolves.not.toBeNull();
    await storage.delete("pages/k");
    await expect(storage.get("pages/k")).resolves.toBeNull();
  });

  it("propagates errors thrown by the bucket for get, put and delete", async () => {
    const failure = new Error("bucket unavailable");
    const cases: {
      label: string;
      options: FakeBucketOptions;
      run: (storage: R2FileStorage) => Promise<unknown>;
    }[] = [
      {
        label: "get",
        options: { failGetWith: failure },
        run: (storage) => storage.get("pages/k"),
      },
      {
        label: "put",
        options: { failPutWith: failure },
        run: (storage) => storage.put("pages/k", "v", "text/plain"),
      },
      {
        label: "delete",
        options: { failDeleteWith: failure },
        run: (storage) => storage.delete("pages/k"),
      },
    ];
    for (const { label, options, run } of cases) {
      const { storage } = createStorage({ "pages/k": "v" }, options);
      await expect(run(storage), label).rejects.toBe(failure);
    }
  });
});
