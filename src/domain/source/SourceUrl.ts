import { isInternalIpAddress } from "./internalIpAddress";

export type SourceUrlCheck =
  | { ok: true; url: string }
  | {
      ok: false;
      reason:
        | "not_https"
        | "invalid_url"
        | "internal_address"
        | "credentials_in_url";
    };

const isInternalHostname = (hostname: string): boolean => {
  const normalized = hostname.toLowerCase().replace(/\.$/, "");
  if (normalized === "localhost" || normalized === "metadata.google.internal")
    return true;
  if (normalized.endsWith(".localhost") || normalized.endsWith(".internal"))
    return true;
  return isInternalIpAddress(normalized);
};

export const checkSourceUrl = (value: string): SourceUrlCheck => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "not_https" };
  if (url.username || url.password)
    return { ok: false, reason: "credentials_in_url" };
  if (isInternalHostname(url.hostname))
    return { ok: false, reason: "internal_address" };
  return { ok: true, url: url.href };
};
