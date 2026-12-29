export const tenantPageKey = (tenantId: string, url: string): string =>
  `tenants/${tenantId}/pages/${encodeURIComponent(url)}`;

export const legacyPageKey = (url: string): string =>
  `pages/${encodeURIComponent(url)}`;
