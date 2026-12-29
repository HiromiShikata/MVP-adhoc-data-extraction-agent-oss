export const invitationTokenHash = async (rawToken: string): Promise<string> =>
  `sha256:${Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("")}`;
