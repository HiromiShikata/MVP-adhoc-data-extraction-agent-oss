import type {
  EncryptedSecret,
  SecretCipherPort,
} from "../../domain/usecase/adapter-interface/crypto/SecretCipherPort";

const toUnpaddedBase64Url = (value: string): string =>
  value.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const decode = (value: string): Uint8Array => {
  const unpadded = toUnpaddedBase64Url(value);
  const normalized = unpadded
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(unpadded.length / 4) * 4, "=");
  const bytes = Uint8Array.from(atob(normalized), (character) =>
    character.charCodeAt(0),
  );
  if (encode(bytes) !== unpadded) throw new Error("Invalid base64url");
  return bytes;
};
const encode = (value: ArrayBuffer | Uint8Array): string =>
  toUnpaddedBase64Url(btoa(String.fromCharCode(...new Uint8Array(value))));
export class WebCryptoSecretCipher implements SecretCipherPort {
  private readonly key: Promise<CryptoKey>;
  constructor(keyBase64Url: string) {
    const bytes = decode(keyBase64Url);
    if (bytes.length !== 32) throw new Error("Encryption key must be 32 bytes");
    this.key = crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
  }
  async encrypt(plainText: string): Promise<EncryptedSecret> {
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await this.key,
      new TextEncoder().encode(plainText),
    );
    return { ciphertext: encode(ciphertext), iv: encode(iv) };
  }
  async decrypt(encrypted: EncryptedSecret): Promise<string | null> {
    try {
      const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: decode(encrypted.iv) },
        await this.key,
        decode(encrypted.ciphertext),
      );
      return new TextDecoder().decode(plaintext);
    } catch {
      return null;
    }
  }
}
