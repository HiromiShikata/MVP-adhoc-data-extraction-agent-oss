import { describe, expect, it } from "vitest";
import { WebCryptoTotpSecretCipher } from "./WebCryptoTotpSecretCipher";

describe("WebCryptoTotpSecretCipher", () => {
  it("encrypts and decrypts with randomized AES-GCM output", async () => {
    const key = btoa(String.fromCharCode(...new Uint8Array(32)));
    const cipher = new WebCryptoTotpSecretCipher(key);
    const first = await cipher.encrypt("totp secret");
    const second = await cipher.encrypt("totp secret");
    expect(first).not.toBe(second);
    await expect(cipher.decrypt(first)).resolves.toBe("totp secret");
    await expect(cipher.decrypt(second)).resolves.toBe("totp secret");
  });

  it("rejects every key that is not exactly 32 decoded bytes", async () => {
    const cases = ["", "not-base64", btoa("short")] as const;
    for (const key of cases) {
      const cipher = new WebCryptoTotpSecretCipher(key);
      await expect(cipher.encrypt("secret")).rejects.toThrow(
        "TOTP_ENCRYPTION_KEY",
      );
      await expect(cipher.decrypt("ciphertext")).rejects.toThrow(
        "TOTP_ENCRYPTION_KEY",
      );
    }
  });
});
