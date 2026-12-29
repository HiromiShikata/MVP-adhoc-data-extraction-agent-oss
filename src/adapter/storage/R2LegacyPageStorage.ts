export class R2LegacyPageStorage {
  constructor(private readonly bucket: R2Bucket) {}

  async list(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const listed = await this.bucket.list({
        prefix,
        ...(cursor ? { cursor } : {}),
      });
      keys.push(...listed.objects.map((object) => object.key));
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
    return keys;
  }

  async get(key: string): Promise<string | null> {
    const object = await this.bucket.get(key);
    return object ? object.text() : null;
  }

  async put(key: string, value: string): Promise<void> {
    await this.bucket.put(key, value);
  }

  async delete(key: string): Promise<void> {
    await this.bucket.delete(key);
  }
}
