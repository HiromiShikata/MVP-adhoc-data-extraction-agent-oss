export type EncryptedSecret = { ciphertext: string; iv: string };

export interface SecretCipherPort {
  encrypt(plainText: string): Promise<EncryptedSecret>;
  decrypt(encrypted: EncryptedSecret): Promise<string | null>;
}
