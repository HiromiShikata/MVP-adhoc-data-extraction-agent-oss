import type { FileStoragePort } from "../../domain/usecase/adapter-interface/storage/FileStoragePort";
export class R2FileStorage implements FileStoragePort {
  constructor(private readonly bucket: R2Bucket) {}
  async put(key: string, value: string, contentType: string) {
    await this.bucket.put(key, value, { httpMetadata: { contentType } });
  }
}
