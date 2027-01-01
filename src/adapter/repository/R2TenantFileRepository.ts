import type { TenantFileRepository } from "../../domain/usecase/adapter-interface/repository/TenantFileRepository";
export class R2TenantFileRepository implements TenantFileRepository {
  constructor(private readonly bucket: R2Bucket) {}
  async deleteTenantFiles(tenantId: string) {
    const prefix = `tenants/${tenantId}/`;
    let cursor: string | undefined;
    const pages: string[][] = [];
    do {
      const listed = await this.bucket.list({
        prefix,
        ...(cursor ? { cursor } : {}),
      });
      const keys = listed.objects.map((object) => object.key);
      pages.push(keys);
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
    for (const keys of pages)
      if (keys.length > 0) await this.bucket.delete(keys);
    return pages.reduce((count, keys) => count + keys.length, 0);
  }
}
