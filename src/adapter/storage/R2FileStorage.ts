import type { FileStoragePort } from "../../domain/usecase/adapter-interface/storage/FileStoragePort";
import type { PageStoragePort } from "../../domain/usecase/adapter-interface/storage/PageStoragePort";
export class R2FileStorage implements FileStoragePort, PageStoragePort {
  constructor(private readonly bucket: R2Bucket) {}
  async put(key: string, value: string | Uint8Array, contentType: string) {
    await this.bucket.put(key, value, { httpMetadata: { contentType } });
  }
  async get(key: string): Promise<Uint8Array | null> {
    const object = await this.bucket.get(key);
    return object ? new Uint8Array(await object.arrayBuffer()) : null;
  }
  async list(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const page =
        cursor === undefined
          ? await this.bucket.list({ prefix })
          : await this.bucket.list({ prefix, cursor });
      keys.push(...page.objects.map((object) => object.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor !== undefined);
    return keys;
  }
  async delete(key: string) {
    await this.bucket.delete(key);
  }
}
