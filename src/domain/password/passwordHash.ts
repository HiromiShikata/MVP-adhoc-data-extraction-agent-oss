export const productionPasswordIterations = 100000;

export type PasswordHasher = {
  iterations: number;
  hashPassword: (password: string) => Promise<string>;
  verifyPassword: (password: string, encodedHash: string) => Promise<boolean>;
};

const webCrypto = (globalThis as unknown as { crypto: Crypto }).crypto;

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const base64ToBytes = (value: string): Uint8Array => {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
};

const equalBytes = (left: Uint8Array, right: Uint8Array): boolean => {
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (left[index] ?? 0) ^ (right[index] ?? 0);
  }
  return difference === 0;
};

export const createPasswordHasher = (options: {
  iterations: number;
}): PasswordHasher => {
  const { iterations } = options;
  if (!Number.isSafeInteger(iterations) || iterations < 1)
    throw new Error("password hash iterations must be a positive integer");

  const deriveHash = async (
    password: string,
    salt: Uint8Array,
  ): Promise<Uint8Array> => {
    const key = await webCrypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await webCrypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations },
      key,
      256,
    );
    return new Uint8Array(bits);
  };

  const hashPassword = async (password: string): Promise<string> => {
    const salt = new Uint8Array(16);
    webCrypto.getRandomValues(salt);
    const hash = await deriveHash(password, salt);
    return `pbkdf2$${iterations}$${bytesToBase64(salt)}$${bytesToBase64(hash)}`;
  };

  const verifyPassword = async (
    password: string,
    encodedHash: string,
  ): Promise<boolean> => {
    const parts = encodedHash.split("$");
    if (
      parts.length !== 4 ||
      parts[0] !== "pbkdf2" ||
      parts[1] !== String(iterations)
    )
      return false;
    const saltValue = parts[2];
    const expectedValue = parts[3];
    if (saltValue === undefined || expectedValue === undefined) return false;
    try {
      const salt = base64ToBytes(saltValue);
      const expected = base64ToBytes(expectedValue);
      return equalBytes(await deriveHash(password, salt), expected);
    } catch {
      return false;
    }
  };

  return { iterations, hashPassword, verifyPassword };
};

export const productionPasswordHasher = createPasswordHasher({
  iterations: productionPasswordIterations,
});

export const hashPassword = (password: string): Promise<string> =>
  productionPasswordHasher.hashPassword(password);

export const verifyPassword = (
  password: string,
  encodedHash: string,
): Promise<boolean> =>
  productionPasswordHasher.verifyPassword(password, encodedHash);
