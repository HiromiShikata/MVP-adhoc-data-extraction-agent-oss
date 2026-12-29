import { describe, expect, it } from "vitest";
import { R2TenantExportFileRepository } from "./R2TenantExportFileRepository";

class InMemoryR2Bucket {
  readonly stored = new Map<
    string,
    { bytes: Uint8Array; contentType?: string }
  >();
  async put(
    key: string,
    bytes: Uint8Array,
    options?: { httpMetadata?: { contentType?: string } },
  ) {
    this.stored.set(key, {
      bytes,
      contentType: options?.httpMetadata?.contentType,
    });
  }
  async get(key: string) {
    const found = this.stored.get(key);
    if (!found) return null;
    return { arrayBuffer: async () => found.bytes.slice().buffer };
  }
}

describe("R2TenantExportFileRepository", () => {
  it("stores the archive as a ZIP and returns the same bytes, or null for an unknown key", async () => {
    const bucket = new InMemoryR2Bucket();
    const repository = new R2TenantExportFileRepository(
      bucket as unknown as R2Bucket,
    );
    const bytes = new Uint8Array([80, 75, 3, 4, 0, 255]);
    await repository.put("tenants/tenant-1/exports/export-1.zip", bytes);
    expect(
      bucket.stored.get("tenants/tenant-1/exports/export-1.zip")?.contentType,
    ).toBe("application/zip");
    expect(
      await repository.get("tenants/tenant-1/exports/export-1.zip"),
    ).toEqual(bytes);
    expect(
      await repository.get("tenants/tenant-1/exports/missing.zip"),
    ).toBeNull();
  });
});
