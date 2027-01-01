const stripBrackets = (address: string): string =>
  address.replace(/^\[|\]$/g, "");

const parseIpv4 = (address: string): number | null => {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
};

const canonicalIpv6 = (address: string): string | null => {
  try {
    return new URL(`https://[${address}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
};

const internalIpv4Ranges: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
];

const isInternalIpv4Value = (value: number): boolean =>
  internalIpv4Ranges.some(([base, prefix]) => {
    const start = parseIpv4(base);
    return (
      start !== null && value >= start && value < start + 2 ** (32 - prefix)
    );
  });

const isInternalCanonicalIpv6 = (canonical: string): boolean => {
  if (canonical === "::" || canonical === "::1") return true;
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if (mapped)
    return isInternalIpv4Value(
      Number.parseInt(mapped[1] ?? "", 16) * 65536 +
        Number.parseInt(mapped[2] ?? "", 16),
    );
  const firstHextet = Number.parseInt(canonical.split(":")[0] || "0", 16);
  return (firstHextet & 0xfe00) === 0xfc00 || (firstHextet & 0xffc0) === 0xfe80;
};

export const isIpAddress = (address: string): boolean => {
  if (address.includes(":"))
    return canonicalIpv6(stripBrackets(address)) !== null;
  return parseIpv4(address) !== null;
};

export const isInternalIpAddress = (address: string): boolean => {
  const bare = stripBrackets(address);
  if (bare.includes(":")) {
    const canonical = canonicalIpv6(bare);
    return canonical !== null && isInternalCanonicalIpv6(canonical);
  }
  const value = parseIpv4(bare);
  return value !== null && isInternalIpv4Value(value);
};
