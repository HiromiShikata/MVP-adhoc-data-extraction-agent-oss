import type { ImportPagePort } from "../../domain/usecase/adapter-interface/import/ImportPagePort";
import type { FileStoragePort } from "../../domain/usecase/adapter-interface/storage/FileStoragePort";

export const tenantPageKey = (tenantId: string, url: string) =>
  `tenants/${tenantId}/pages/${encodeURIComponent(url)}`;

export class HttpImportPage implements ImportPagePort {
  constructor(
    private readonly fetcher: typeof fetch = fetch.bind(globalThis),
    private readonly storage?: FileStoragePort,
  ) {}

  async fetchPage(url: string, tenantId: string): Promise<string> {
    const response = await this.fetcher(url);
    if (!response.ok)
      throw new Error(`Import page returned ${response.status}`);
    const html = await response.text();
    if (this.storage)
      await this.storage.put(
        tenantPageKey(tenantId, url),
        html,
        "text/html; charset=utf-8",
      );
    return html;
  }
}
