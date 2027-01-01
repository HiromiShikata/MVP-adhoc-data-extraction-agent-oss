import { isInternalIpAddress } from "./internalIpAddress";

export type ResolvedAddressCheck =
  { ok: true } | { ok: false; reason: "internal_address" | "unresolved_host" };

export const checkResolvedAddresses = (
  addresses: string[],
): ResolvedAddressCheck => {
  if (addresses.length === 0) return { ok: false, reason: "unresolved_host" };
  if (addresses.some((address) => isInternalIpAddress(address)))
    return { ok: false, reason: "internal_address" };
  return { ok: true };
};
