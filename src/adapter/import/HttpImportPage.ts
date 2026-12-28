import type { ImportPagePort } from "../../domain/usecase/adapter-interface/import/ImportPagePort";
import type { FileStoragePort } from "../../domain/usecase/adapter-interface/storage/FileStoragePort";

export class HttpImportPage implements ImportPagePort {
  constructor(
    private readonly fetcher: typeof fetch = fetch.bind(globalThis),
    private readonly storage?: FileStoragePort,
  ) {}

  async fetchPage(url: string): Promise<string> {
    const response = await this.fetcher(url);
    if (!response.ok)
      throw new Error(`Import page returned ${response.status}`);
    const html = await response.text();
    if (this.storage)
      await this.storage.put(
        `pages/${encodeURIComponent(url)}`,
        html,
        "text/html; charset=utf-8",
      );
    return html;
  }
}
