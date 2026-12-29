export const totpStepSeconds = 30;
export const totpDigits = 6;
const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const decodeBase32 = (value: string): Uint8Array => {
  let bits = 0;
  let buffer = 0;
  const output: number[] = [];
  for (const character of value.toUpperCase().replace(/=+$/, "")) {
    const index = base32Alphabet.indexOf(character);
    if (index < 0) throw new Error("Invalid base32 secret");
    buffer = (buffer << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      output.push((buffer >>> bits) & 0xff);
    }
  }
  return new Uint8Array(output);
};
const encodeBase32 = (bytes: Uint8Array): string => {
  let bits = 0;
  let buffer = 0;
  let output = "";
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += base32Alphabet[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) output += base32Alphabet[(buffer << (5 - bits)) & 31];
  return output;
};
export const generateTotpSecret = (): string => {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return encodeBase32(bytes);
};
export const totpStepAt = (unixSeconds: number): number =>
  Math.floor(unixSeconds / totpStepSeconds);
export const totpCodeForStep = async (
  secretBase32: string,
  step: number,
): Promise<string> => {
  const key = await crypto.subtle.importKey(
    "raw",
    decodeBase32(secretBase32),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const counter = new ArrayBuffer(8);
  const view = new DataView(counter);
  view.setUint32(4, step >>> 0);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    ((digest[offset + 1] ?? 0) << 16) |
    ((digest[offset + 2] ?? 0) << 8) |
    (digest[offset + 3] ?? 0);
  return String(binary % 1_000_000).padStart(totpDigits, "0");
};
export const isTotpCodeShape = (input: string): boolean =>
  /^\d{6}$/.test(input.trim());
export const matchTotpCode = async (
  secretBase32: string,
  code: string,
  unixSeconds: number,
): Promise<number | null> => {
  const normalized = code.trim();
  if (!isTotpCodeShape(normalized)) return null;
  const step = totpStepAt(unixSeconds);
  for (const candidate of [step - 1, step, step + 1])
    if ((await totpCodeForStep(secretBase32, candidate)) === normalized)
      return candidate;
  return null;
};
export const totpOtpauthUri = (input: {
  secretBase32: string;
  accountName: string;
  issuer: string;
}): string => {
  const issuer = encodeURIComponent(input.issuer);
  const accountName = encodeURIComponent(input.accountName);
  return `otpauth://totp/${issuer}:${accountName}?secret=${input.secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
};
