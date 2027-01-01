type LegacyPageTenantLink = {
  tenantId: string;
  url: string;
};

export class D1LegacyPageTenantLinkRepository {
  constructor(private readonly database: D1Database) {}

  async listPageTenantLinks(): Promise<LegacyPageTenantLink[]> {
    const rows = await this.database
      .prepare(
        "SELECT DISTINCT di.tenant_id,ds.source_url,ds.urls_json FROM data_imports di JOIN data_sources ds ON ds.id=di.data_source_id",
      )
      .bind()
      .all<{
        tenant_id: string;
        source_url: string;
        urls_json: string | null;
      }>();
    return rows.results.flatMap((row) => {
      const urls = row.urls_json ? (JSON.parse(row.urls_json) as unknown) : [];
      const pageUrls = Array.isArray(urls)
        ? urls.filter((url): url is string => typeof url === "string")
        : [];
      if (pageUrls.length === 0) pageUrls.push(String(row.source_url));
      return pageUrls.map((url) => ({
        tenantId: String(row.tenant_id),
        url,
      }));
    });
  }

  async listTenantIdsByLegacyPageKeys(
    keys: string[],
  ): Promise<Map<string, Set<string>>> {
    const links = await this.listPageTenantLinks();
    const urls = new Map(
      keys.map((key) => [key, decodeURIComponent(key.slice("pages/".length))]),
    );
    const tenantIdsByKey = new Map(keys.map((key) => [key, new Set<string>()]));
    for (const link of links)
      for (const [key, url] of urls)
        if (link.url === url) tenantIdsByKey.get(key)?.add(link.tenantId);
    return tenantIdsByKey;
  }
}
