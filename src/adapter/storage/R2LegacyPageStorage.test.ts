import { describe, expect, it } from "vitest";
import { R2LegacyPageStorage } from "./R2LegacyPageStorage";

type ObjectRecord = { key: string; value: string };

class InMemoryR2Bucket {
  readonly puts: ObjectRecord[] = [];
  readonly deletes: string[] = [];

  constructor(
    readonly objects: ObjectRecord[],
    private readonly failure: Error | null = null,
  ) {}

  async list(input: { prefix: string }) {
    if (this.failure) throw this.failure;
    return {
      objects: this.objects
        .filter((object) => object.key.startsWith(input.prefix))
        .map((object) => ({ key: object.key })),
      truncated: false,
    };
  }

  async get(key: string) {
    if (this.failure) throw this.failure;
    const object = this.objects.find((candidate) => candidate.key === key);
    return object ? { text: async () => object.value } : null;
  }

  async put(key: string, value: string) {
    if (this.failure) throw this.failure;
    this.puts.push({ key, value });
  }

  async delete(key: string) {
    if (this.failure) throw this.failure;
    this.deletes.push(key);
  }
}

describe("R2LegacyPageStorage", () => {
  it("lists only legacy pages and reads, writes, and deletes by key", async () => {
    const bucket = new InMemoryR2Bucket([
      { key: "pages/https%3A%2F%2Fexample.com%2Fone", value: "one" },
      { key: "pages/https%3A%2F%2Fexample.com%2Ftwo", value: "two" },
      { key: "tenants/tenant-1/pages/other", value: "other" },
    ]);
    const storage = new R2LegacyPageStorage(bucket as unknown as R2Bucket);

    await expect(storage.list("pages/")).resolves.toEqual([
      "pages/https%3A%2F%2Fexample.com%2Fone",
      "pages/https%3A%2F%2Fexample.com%2Ftwo",
    ]);
    await expect(
      storage.get("pages/https%3A%2F%2Fexample.com%2Fone"),
    ).resolves.toBe("one");
    await expect(storage.get("pages/missing")).resolves.toBeNull();

    await storage.put("tenants/tenant-1/pages/copied", "copied");
    await storage.delete("pages/https%3A%2F%2Fexample.com%2Fone");
    expect(bucket.puts).toEqual([
      { key: "tenants/tenant-1/pages/copied", value: "copied" },
    ]);
    expect(bucket.deletes).toEqual(["pages/https%3A%2F%2Fexample.com%2Fone"]);
  });

  it("propagates R2 binding errors", async () => {
    const failure = new Error("R2 unavailable");
    const storage = new R2LegacyPageStorage(
      new InMemoryR2Bucket([], failure) as unknown as R2Bucket,
    );
    const operations = [
      () => storage.list("pages/"),
      () => storage.get("pages/page"),
      () => storage.put("pages/page", "page"),
      () => storage.delete("pages/page"),
    ];

    for (const operation of operations)
      await expect(operation()).rejects.toBe(failure);
  });
});
