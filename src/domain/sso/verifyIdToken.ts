import type { OidcJwkSet } from "../usecase/adapter-interface/oidc/OidcProviderPort";

export type IdTokenVerificationResult =
  | { ok: true; email: string }
  | {
      ok: false;
      reason:
        | "malformed"
        | "unsupported_algorithm"
        | "unknown_key"
        | "bad_signature"
        | "wrong_issuer"
        | "wrong_audience"
        | "wrong_nonce"
        | "expired"
        | "email_missing"
        | "email_not_verified";
    };

const decode = (value: string): unknown => {
  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  return JSON.parse(
    new TextDecoder().decode(
      Uint8Array.from(atob(normalized), (character) => character.charCodeAt(0)),
    ),
  );
};

export const verifyIdToken = async (input: {
  idToken: string;
  jwks: OidcJwkSet;
  issuer: string;
  audience: string;
  nonce: string;
  nowEpochSeconds: number;
}): Promise<IdTokenVerificationResult> => {
  const parts = input.idToken.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  const [encodedHeader, encodedPayload, encodedSignature] = parts as [
    string,
    string,
    string,
  ];
  let header: { alg?: unknown; kid?: unknown };
  let payload: Record<string, unknown>;
  let signature: Uint8Array;
  try {
    header = decode(encodedHeader) as { alg?: unknown; kid?: unknown };
    payload = decode(encodedPayload) as Record<string, unknown>;
    const normalized = encodedSignature
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(encodedSignature.length / 4) * 4, "=");
    signature = Uint8Array.from(atob(normalized), (character) =>
      character.charCodeAt(0),
    );
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (header.alg !== "RS256")
    return { ok: false, reason: "unsupported_algorithm" };
  const key =
    typeof header.kid === "string"
      ? input.jwks.keys.find((candidate) => candidate.kid === header.kid)
      : input.jwks.keys.length === 1
        ? input.jwks.keys[0]
        : null;
  if (!key) return { ok: false, reason: "unknown_key" };
  if (payload.iss !== input.issuer)
    return { ok: false, reason: "wrong_issuer" };
  const audiences =
    typeof payload.aud === "string"
      ? [payload.aud]
      : Array.isArray(payload.aud) &&
          payload.aud.every((value) => typeof value === "string")
        ? payload.aud
        : [];
  if (!audiences.includes(input.audience))
    return { ok: false, reason: "wrong_audience" };
  if (payload.nonce !== input.nonce)
    return { ok: false, reason: "wrong_nonce" };
  if (typeof payload.exp !== "number" || payload.exp <= input.nowEpochSeconds)
    return { ok: false, reason: "expired" };
  if (typeof payload.email !== "string" || payload.email.length === 0)
    return { ok: false, reason: "email_missing" };
  if (payload.email_verified === false)
    return { ok: false, reason: "email_not_verified" };
  try {
    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      key,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    if (
      !(await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        cryptoKey,
        signature,
        new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`),
      ))
    )
      return { ok: false, reason: "bad_signature" };
  } catch {
    return { ok: false, reason: "bad_signature" };
  }
  return { ok: true, email: payload.email.toLowerCase() };
};
