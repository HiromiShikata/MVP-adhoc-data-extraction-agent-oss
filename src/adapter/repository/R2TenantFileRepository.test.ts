import { describe, expect, it } from "vitest";
import { HttpImportPage, tenantPageKey } from "../import/HttpImportPage";
import { R2TenantFileRepository } from "./R2TenantFileRepository";

type ListedObject = { key: string };
class InMemoryBucket {
  readonly deleted: string[][] = [];
  constructor(readonly objects: ListedObject[]) {}
  async list(input: { prefix: string; cursor?: string }) {
    const matching = this.objects.filter((object) =>
      object.key.startsWith(input.prefix),
    );
    if (!input.cursor)
      return { objects: matching.slice(0, 1), truncated: true, cursor: "next" };
    return { objects: matching.slice(1), truncated: false };
  }
  async delete(keys: string[]) {
    this.deleted.push(keys);
    for (const key of keys) {
      const index = this.objects.findIndex((object) => object.key === key);
      if (index >= 0) this.objects.splice(index, 1);
    }
  }
}

describe("R2TenantFileRepository", () => {
  it("deletes every paginated object for one tenant and keeps another tenant", async () => {
    const tenantId = "tenant-1";
    const firstUrl = "https://example.com/first.csv";
    const secondUrl = "https://example.com/second.csv";
    const otherTenantId = "tenant-2";
    const otherTenantUrl = "https://example.com/other.csv";
    const firstKey = tenantPageKey(tenantId, firstUrl);
    const secondKey = tenantPageKey(tenantId, secondUrl);
    const otherTenantKey = tenantPageKey(otherTenantId, otherTenantUrl);
    const bucket = new InMemoryBucket([
      { key: firstKey },
      { key: secondKey },
      { key: otherTenantKey },
    ]);
    const repository = new R2TenantFileRepository(bucket);
    await expect(repository.deleteTenantFiles(tenantId)).resolves.toBe(2);
    expect(bucket.deleted).toEqual([[firstKey], [secondKey]]);
    expect(bucket.objects).toEqual([{ key: otherTenantKey }]);
  });

  it("stores an imported tenant page under the tenant key prefix", async () => {
    let storedKey = "";
    const storage = {
      put: async (key: string) => {
        storedKey = key;
      },
    };
    const adapter = new HttpImportPage(
      async () => new Response("<html>page</html>", { status: 200 }),
      storage,
    );
    const fetchPageForTenant = adapter.fetchPage as unknown as (
      url: string,
      tenantId: string,
    ) => Promise<string>;

    await fetchPageForTenant.call(adapter, "https://example.com/a", "tenant-a");

    expect(storedKey).toBe(tenantPageKey("tenant-a", "https://example.com/a"));
  });
});
