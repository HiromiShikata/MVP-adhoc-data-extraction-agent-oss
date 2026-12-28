import { describe, expect, it } from "vitest";
import { WebCryptoSecretCipher } from "./WebCryptoSecretCipher";

describe("WebCryptoSecretCipher", () => {
  it("rejects keys that are not 32 decoded bytes", () => {
    expect(() => new WebCryptoSecretCipher("short")).toThrow();
  });
  it("encrypts with a fresh IV and decrypts only authentic ciphertext", async () => {
    const key = btoa(String.fromCharCode(...new Uint8Array(32)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    const cipher = new WebCryptoSecretCipher(key);
    const first = await cipher.encrypt("secret-value");
    const second = await cipher.encrypt("secret-value");
    expect(first.ciphertext).not.toBe("secret-value");
    expect(first.iv).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(first.iv).not.toBe(second.iv);
    await expect(cipher.decrypt(first)).resolves.toBe("secret-value");
    await expect(
      cipher.decrypt({
        ciphertext: `${first.ciphertext.slice(0, -1)}x`,
        iv: first.iv,
      }),
    ).resolves.toBeNull();
  });
  it("round-trips plaintext for a 32-byte key in either standard base64 or base64url", async () => {
    const bytes = new Uint8Array(32).fill(0xfb);
    const standard = btoa(String.fromCharCode(...bytes));
    const cases = [
      { encoding: "standard base64 with padding", key: standard },
      {
        encoding: "base64url",
        key: standard
          .replace(/\+/g, "-")
          .replace(/\//g, "_")
          .replace(/=+$/, ""),
      },
    ] as const;
    for (const testCase of cases) {
      const cipher = new WebCryptoSecretCipher(testCase.key);
      const encrypted = await cipher.encrypt("client-secret");
      await expect(cipher.decrypt(encrypted), testCase.encoding).resolves.toBe(
        "client-secret",
      );
    }
  });
  it("rejects a key that decodes to a length other than 32 bytes with the length message", () => {
    const encodeUrl = (bytes: Uint8Array) =>
      btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
    const cases = [
      { length: 16, key: encodeUrl(new Uint8Array(16).fill(7)) },
      { length: 33, key: encodeUrl(new Uint8Array(33).fill(7)) },
    ] as const;
    for (const testCase of cases) {
      expect(
        () => new WebCryptoSecretCipher(testCase.key),
        `${testCase.length} bytes`,
      ).toThrow("Encryption key must be 32 bytes");
    }
  });
});
