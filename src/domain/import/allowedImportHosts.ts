export const parseAllowedImportHosts = (value: string | undefined): string[] =>
  value
    ?.split(",")
    .map((host) => host.trim())
    .filter(Boolean) ?? [];

export const isAllowedImportUrl = (
  value: unknown,
  allowedHosts: readonly string[],
): boolean => {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && allowedHosts.includes(url.hostname);
  } catch {
    return false;
  }
};

export const GENERAL_IMPORT_HOSTS: readonly string[] = [];

// Under the generalized data source (flag ON), an empty list means any host; a non-empty list still narrows it.
export const isImportHostAllowed = (
  hostname: string,
  allowedHosts: readonly string[],
): boolean => allowedHosts.length === 0 || allowedHosts.includes(hostname);
