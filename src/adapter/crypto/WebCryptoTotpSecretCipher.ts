import type { SecretCipher } from "../../domain/usecase/adapter-interface/SecretCipher";

const decodeKey = (keyBase64: string): Uint8Array => {
  try {
    const decoded = Uint8Array.from(atob(keyBase64), (character) =>
      character.charCodeAt(0),
    );
    if (decoded.length !== 32) throw new Error("invalid length");
    return decoded;
  } catch {
    throw new Error("Invalid TOTP_ENCRYPTION_KEY: expected base64 of 32 bytes");
  }
};
export class WebCryptoTotpSecretCipher implements SecretCipher {
  constructor(private readonly keyBase64: string) {}
  private async key() {
    return crypto.subtle.importKey(
      "raw",
      decodeKey(this.keyBase64),
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
  }
  async encrypt(plainText: string) {
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const encrypted = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        await this.key(),
        new TextEncoder().encode(plainText),
      ),
    );
    const output = new Uint8Array(iv.length + encrypted.length);
    output.set(iv);
    output.set(encrypted, iv.length);
    return btoa(String.fromCharCode(...output));
  }
  async decrypt(cipherText: string) {
    await this.key();
    const bytes = Uint8Array.from(atob(cipherText), (character) =>
      character.charCodeAt(0),
    );
    if (bytes.length <= 12) throw new Error("Invalid encrypted TOTP secret");
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12) },
      await this.key(),
      bytes.slice(12),
    );
    return new TextDecoder().decode(plain);
  }
}
