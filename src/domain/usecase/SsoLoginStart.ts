import type { OidcProviderPort } from "./adapter-interface/oidc/OidcProviderPort";
import type { SsoLoginAttemptRepository } from "./adapter-interface/repository/SsoLoginAttemptRepository";
import type { TenantIdentityProviderRepository } from "./adapter-interface/repository/TenantIdentityProviderRepository";

export type SsoLoginStartDependencies = {
  identityProviders: TenantIdentityProviderRepository;
  attempts: SsoLoginAttemptRepository;
  oidc: OidcProviderPort;
};
const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const digest = async (value: string): Promise<Uint8Array> =>
  new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
export const startSsoLogin = async (
  dependencies: SsoLoginStartDependencies,
  input: { tenantId: string; redirectUri: string; nowIso: string },
): Promise<
  | { ok: true; authorizationUrl: string; bindingToken: string }
  | { ok: false; reason: "sso_not_configured" | "issuer_unreachable" }
> => {
  const provider = await dependencies.identityProviders.findByTenantId(
    input.tenantId,
  );
  if (!provider) return { ok: false, reason: "sso_not_configured" };
  const discovery = await dependencies.oidc.discover(provider.issuer);
  if (!discovery) return { ok: false, reason: "issuer_unreachable" };
  const stateBytes = new Uint8Array(32);
  crypto.getRandomValues(stateBytes);
  const nonceBytes = new Uint8Array(32);
  crypto.getRandomValues(nonceBytes);
  const verifierBytes = new Uint8Array(32);
  crypto.getRandomValues(verifierBytes);
  const bindingBytes = new Uint8Array(32);
  crypto.getRandomValues(bindingBytes);
  const bindingToken = base64url(bindingBytes);
  const state = base64url(stateBytes);
  const nonce = base64url(nonceBytes);
  const codeVerifier = base64url(verifierBytes);
  const codeChallenge = base64url(await digest(codeVerifier));
  const stateHash = Array.from(await digest(state), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const bindingHash = Array.from(await digest(bindingToken), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  await dependencies.attempts.save({
    stateHash,
    tenantId: input.tenantId,
    nonce,
    codeVerifier,
    bindingHash,
    expiresAt: new Date(
      Date.parse(input.nowIso) + 10 * 60 * 1000,
    ).toISOString(),
  });
  const url = new URL(discovery.authorizationEndpoint);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: provider.clientId,
    redirect_uri: input.redirectUri,
    scope: "openid email",
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  }).toString();
  return { ok: true, authorizationUrl: url.toString(), bindingToken };
};
