export interface PageStoragePort {
  list(prefix: string): Promise<string[]>;
  get(key: string): Promise<Uint8Array | null>;
  put(
    key: string,
    value: string | Uint8Array,
    contentType: string,
  ): Promise<void>;
  delete(key: string): Promise<void>;
}
