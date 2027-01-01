import type { TenantExportFileRepository } from "../../domain/usecase/adapter-interface/repository/TenantExportFileRepository";

export class R2TenantExportFileRepository
  implements TenantExportFileRepository
{
  constructor(private readonly bucket: R2Bucket) {}
  async put(key: string, bytes: Uint8Array): Promise<void> {
    await this.bucket.put(key, bytes, {
      httpMetadata: { contentType: "application/zip" },
    });
  }
  async get(key: string): Promise<Uint8Array | null> {
    const object = await this.bucket.get(key);
    if (!object) return null;
    return new Uint8Array(await object.arrayBuffer());
  }
}
