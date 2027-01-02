const rfc6238Seed = "12345678901234567890";
const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const encodeBase32 = (bytes: Uint8Array): string => {
  let buffer = 0;
  let bits = 0;
  let output = "";
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      output += base32Alphabet[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += base32Alphabet[(buffer << (5 - bits)) & 31];
  return output;
};

export const rfc6238TestSecretBytes = (): Uint8Array =>
  new TextEncoder().encode(rfc6238Seed);

export const rfc6238TestSecretBase32 = encodeBase32(rfc6238TestSecretBytes());
