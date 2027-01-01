export interface FileStoragePort {
  put(key: string, value: string, contentType: string): Promise<void>;
}
