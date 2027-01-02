import { describe, expect, it } from "vitest";
import type { OidcJwkSet } from "../usecase/adapter-interface/oidc/OidcProviderPort";
import { verifyIdToken } from "./verifyIdToken";

const encoder = new TextEncoder();
// Generated once at load so that RSA key generation is not counted against each test's timeout.
const keyPair = await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
);
const base64url = (value: ArrayBuffer | Uint8Array | string) => {
  const bytes =
    typeof value === "string" ? encoder.encode(value) : new Uint8Array(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
};

describe("verifyIdToken", () => {
  it("accepts a signed RS256 token and lowercases its email", async () => {
    const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const jwks: OidcJwkSet = { keys: [{ ...jwk, kid: "key-1" }] };
    const header = base64url(JSON.stringify({ alg: "RS256", kid: "key-1" }));
    const payload = base64url(
      JSON.stringify({
        iss: "https://issuer.example",
        aud: ["client-1"],
        nonce: "nonce-1",
        exp: 200,
        email: "USER@Example.COM",
        email_verified: true,
      }),
    );
    const signingInput = `${header}.${payload}`;
    const signature = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      keyPair.privateKey,
      encoder.encode(signingInput),
    );
    await expect(
      verifyIdToken({
        idToken: `${signingInput}.${base64url(signature)}`,
        jwks,
        issuer: "https://issuer.example",
        audience: "client-1",
        nonce: "nonce-1",
        nowEpochSeconds: 100,
      }),
    ).resolves.toEqual({ ok: true, email: "user@example.com" });
  });

  it("returns each explicit verification failure", async () => {
    const cases = [
      { name: "malformed", idToken: "not-a-jwt", expected: "malformed" },
      {
        name: "unsupported algorithm",
        idToken: `${base64url('{"alg":"HS256"}')}.${base64url("{}")}.${base64url("sig")}`,
        expected: "unsupported_algorithm",
      },
      {
        name: "unknown key",
        idToken: `${base64url('{"alg":"RS256","kid":"missing"}')}.${base64url('{"iss":"https://issuer.example","aud":"client-1","nonce":"nonce-1","exp":200,"email":"u@example.com","email_verified":true}')}.${base64url("sig")}`,
        expected: "unknown_key",
      },
    ] as const;
    for (const testCase of cases) {
      await expect(
        verifyIdToken({
          idToken: testCase.idToken,
          jwks: { keys: [] },
          issuer: "https://issuer.example",
          audience: "client-1",
          nonce: "nonce-1",
          nowEpochSeconds: 100,
        }),
      ).resolves.toEqual({ ok: false, reason: testCase.expected });
    }
  });

  it("uses the only key when kid is absent and rejects ambiguous key sets", async () => {
    const keyPair = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const header = base64url('{"alg":"RS256"}');
    const payload = base64url(
      '{"iss":"https://issuer.example","aud":"client-1","nonce":"nonce-1","exp":200,"email":"u@example.com","email_verified":true}',
    );
    const signingInput = `${header}.${payload}`;
    const signature = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      keyPair.privateKey,
      encoder.encode(signingInput),
    );
    const token = `${signingInput}.${base64url(signature)}`;
    await expect(
      verifyIdToken({
        idToken: token,
        jwks: { keys: [jwk] },
        issuer: "https://issuer.example",
        audience: "client-1",
        nonce: "nonce-1",
        nowEpochSeconds: 100,
      }),
    ).resolves.toEqual({ ok: true, email: "u@example.com" });
    await expect(
      verifyIdToken({
        idToken: token,
        jwks: { keys: [jwk, jwk] },
        issuer: "https://issuer.example",
        audience: "client-1",
        nonce: "nonce-1",
        nowEpochSeconds: 100,
      }),
    ).resolves.toEqual({ ok: false, reason: "unknown_key" });
  });

  it("returns claim and signature failures", async () => {
    const cases = [
      {
        name: "bad signature",
        payload: {
          iss: "https://issuer.example",
          aud: "client-1",
          nonce: "nonce-1",
          exp: 200,
          email: "u@example.com",
          email_verified: true,
        },
        signature: "bad",
        expected: "bad_signature",
      },
      {
        name: "wrong issuer",
        payload: {
          iss: "https://other.example",
          aud: "client-1",
          nonce: "nonce-1",
          exp: 200,
          email: "u@example.com",
          email_verified: true,
        },
        expected: "wrong_issuer",
      },
      {
        name: "wrong audience",
        payload: {
          iss: "https://issuer.example",
          aud: "other",
          nonce: "nonce-1",
          exp: 200,
          email: "u@example.com",
          email_verified: true,
        },
        expected: "wrong_audience",
      },
      {
        name: "wrong nonce",
        payload: {
          iss: "https://issuer.example",
          aud: "client-1",
          nonce: "other",
          exp: 200,
          email: "u@example.com",
          email_verified: true,
        },
        expected: "wrong_nonce",
      },
      {
        name: "expired",
        payload: {
          iss: "https://issuer.example",
          aud: "client-1",
          nonce: "nonce-1",
          exp: 100,
          email: "u@example.com",
          email_verified: true,
        },
        expected: "expired",
      },
      {
        name: "missing email",
        payload: {
          iss: "https://issuer.example",
          aud: "client-1",
          nonce: "nonce-1",
          exp: 200,
        },
        expected: "email_missing",
      },
      {
        name: "unverified email",
        payload: {
          iss: "https://issuer.example",
          aud: "client-1",
          nonce: "nonce-1",
          exp: 200,
          email: "u@example.com",
          email_verified: false,
        },
        expected: "email_not_verified",
      },
      {
        name: "email without an email_verified claim",
        payload: {
          iss: "https://issuer.example",
          aud: "client-1",
          nonce: "nonce-1",
          exp: 200,
          email: "u@example.com",
        },
        expected: "email_not_verified",
      },
      {
        name: "email_verified that is not the boolean true",
        payload: {
          iss: "https://issuer.example",
          aud: "client-1",
          nonce: "nonce-1",
          exp: 200,
          email: "u@example.com",
          email_verified: "true",
        },
        expected: "email_not_verified",
      },
    ] as const;
    for (const testCase of cases) {
      const token = `${base64url('{"alg":"RS256","kid":"key-1"}')}.${base64url(JSON.stringify(testCase.payload))}.${base64url(testCase.signature ?? "sig")}`;
      await expect(
        verifyIdToken({
          idToken: token,
          jwks: { keys: [{ kty: "RSA", kid: "key-1" }] },
          issuer: "https://issuer.example",
          audience: "client-1",
          nonce: "nonce-1",
          nowEpochSeconds: 100,
        }),
      ).resolves.toEqual({ ok: false, reason: testCase.expected });
    }
  });
});
