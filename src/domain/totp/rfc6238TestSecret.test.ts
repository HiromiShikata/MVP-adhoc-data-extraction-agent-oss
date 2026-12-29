import { describe, expect, it } from "vitest";
import {
  rfc6238TestSecretBase32,
  rfc6238TestSecretBytes,
} from "./rfc6238TestSecret.testSupport";

describe("RFC 6238 test secret helper", () => {
  it("encodes the RFC 6238 seed bytes to the Base32 value an independent bit-string encoder derives", () => {
    const bytes = new TextEncoder().encode("12345678901234567890");
    const bitString = Array.from(bytes, (byte) =>
      byte.toString(2).padStart(8, "0"),
    ).join("");
    const paddedBitString = bitString.padEnd(
      Math.ceil(bitString.length / 5) * 5,
      "0",
    );
    const expected = (paddedBitString.match(/.{5}/g) ?? [])
      .map(
        (chunk) =>
          "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[Number.parseInt(chunk, 2)],
      )
      .join("");
    expect(rfc6238TestSecretBytes()).toEqual(bytes);
    expect(rfc6238TestSecretBase32).toBe(expected);
    expect(rfc6238TestSecretBase32).toHaveLength(32);
  });
});
