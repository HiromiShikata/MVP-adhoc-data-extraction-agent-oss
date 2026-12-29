import { legacyPageKey, tenantPageKey } from "../../domain/import/pageKey";
import { isIpAddress } from "../../domain/source/internalIpAddress";
import { checkResolvedAddresses } from "../../domain/source/resolvedAddressCheck";
import { checkSourceUrl } from "../../domain/source/SourceUrl";
import type { ImportPagePort } from "../../domain/usecase/adapter-interface/import/ImportPagePort";
import type { HostResolverPort } from "../../domain/usecase/adapter-interface/network/HostResolverPort";
import type { FileStoragePort } from "../../domain/usecase/adapter-interface/storage/FileStoragePort";

export { legacyPageKey, tenantPageKey };

const maxRedirects = 5;

// The connection is not pinned to the address that was checked. The runtime
// resolves the host again when it connects, and its outbound network filter
// refuses an address that is private, loopback, or link-local, including
// 100.64.0.0/10. The integration test
// HttpImportPage.workerd.integration.test.ts runs that filter in a local workerd.
export const fetchWithoutFollowingRedirects = (
  url: string,
): Promise<Response> => fetch(url, { redirect: "manual" });

const requireSourceUrl = (value: string): string => {
  const checked = checkSourceUrl(value);
  if (!checked.ok) throw new Error(`source URL rejected: ${checked.reason}`);
  return checked.url;
};

export class HttpImportPage implements ImportPagePort {
  constructor(
    private readonly fetcher: (
      url: string,
    ) => Promise<Response> = fetchWithoutFollowingRedirects,
    private readonly storage?: FileStoragePort,
    private readonly resolver?: HostResolverPort,
    private readonly useTenantPageKey = true,
  ) {}

  async fetchPage(url: string, tenantId: string): Promise<string> {
    let currentUrl = requireSourceUrl(url);
    for (let redirectCount = 0; ; redirectCount += 1) {
      await this.requireResolvedPublicHost(currentUrl);
      const response = await this.fetcher(currentUrl);
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        if (redirectCount >= maxRedirects)
          throw new Error("too many redirects");
        currentUrl = requireSourceUrl(new URL(location, currentUrl).href);
        continue;
      }
      if (!response.ok)
        throw new Error(`Import page returned ${response.status}`);
      const html = await response.text();
      if (this.storage)
        await this.storage.put(
          this.useTenantPageKey
            ? tenantPageKey(tenantId, url)
            : legacyPageKey(url),
          html,
          "text/html; charset=utf-8",
        );
      return html;
    }
  }

  private async requireResolvedPublicHost(url: string): Promise<void> {
    if (!this.resolver) return;
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    const addresses = isIpAddress(host)
      ? [host]
      : await this.resolver.resolve(host);
    const checked = checkResolvedAddresses(addresses);
    if (!checked.ok) throw new Error(`source host rejected: ${checked.reason}`);
  }
}
