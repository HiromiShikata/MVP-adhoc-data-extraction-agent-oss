export const sessionTokenHash = async (sessionToken: string): Promise<string> =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(sessionToken),
      ),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
