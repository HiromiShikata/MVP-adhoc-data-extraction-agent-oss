export const sha256Hex = async (value: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");

// A uniformly random six-digit code, zero-padded.
export const newSixDigitCode = (): string => {
  const limit = 1000000;
  const bytes = new Uint32Array(1);
  const max = Math.floor(0x100000000 / limit) * limit;
  for (;;) {
    crypto.getRandomValues(bytes);
    const value = bytes[0] ?? 0;
    if (value < max) return String(value % limit).padStart(6, "0");
  }
};
