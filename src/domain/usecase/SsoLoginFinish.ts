import { sessionTokenHash } from "../session/sessionTokenHash";
import { verifyIdToken } from "../sso/verifyIdToken";
import type { SecretCipherPort } from "./adapter-interface/crypto/SecretCipherPort";
import type { OidcProviderPort } from "./adapter-interface/oidc/OidcProviderPort";
import type { AuditLogRepository } from "./adapter-interface/repository/AuditLogRepository";
import type { SessionRepository } from "./adapter-interface/repository/SessionRepository";
import type { SsoLoginAttemptRepository } from "./adapter-interface/repository/SsoLoginAttemptRepository";
import type { TenantIdentityProviderRepository } from "./adapter-interface/repository/TenantIdentityProviderRepository";
import type { UserRepository } from "./adapter-interface/repository/UserRepository";

export type SsoLoginFinishDependencies = {
  identityProviders: TenantIdentityProviderRepository;
  attempts: SsoLoginAttemptRepository;
  oidc: OidcProviderPort;
  cipher: SecretCipherPort;
  users: UserRepository;
  sessions: SessionRepository;
  audit: AuditLogRepository;
};
export type SsoLoginFinishResult =
  | { ok: true; userId: string; sessionToken: string }
  | {
      ok: false;
      reason:
        | "unknown_state"
        | "expired_state"
        | "sso_not_configured"
        | "secret_decrypt_failed"
        | "token_exchange_failed"
        | "invalid_id_token"
        | "binding_mismatch"
        | "user_not_invited"
        | "user_suspended";
    };
const digestHex = async (value: string): Promise<string> =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
const randomToken = (): string => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
};
export const finishSsoLogin = async (
  dependencies: SsoLoginFinishDependencies,
  input: {
    state: string;
    code: string;
    bindingToken: string | null;
    redirectUri: string;
    nowIso: string;
    nowEpochSeconds: number;
  },
): Promise<SsoLoginFinishResult> => {
  const stateHash = await digestHex(input.state);
  const attempt = await dependencies.attempts.findByStateHash(stateHash);
  if (!attempt) return { ok: false, reason: "unknown_state" };
  await dependencies.attempts.deleteByStateHash(stateHash);
  let userId: string | null = null;
  const failure = async (
    reason: Exclude<SsoLoginFinishResult, { ok: true }>["reason"],
  ): Promise<SsoLoginFinishResult> => {
    await dependencies.audit.save({
      tenantId: attempt.tenantId,
      userId,
      action: "sso.login.failure",
      detail: reason,
      occurredAt: input.nowIso,
    });
    return { ok: false, reason };
  };
  if (attempt.expiresAt <= input.nowIso) return failure("expired_state");
  if (
    input.bindingToken === null ||
    (await digestHex(input.bindingToken)) !== attempt.bindingHash
  )
    return failure("binding_mismatch");
  const provider = await dependencies.identityProviders.findByTenantId(
    attempt.tenantId,
  );
  if (!provider) return failure("sso_not_configured");
  const secret = await dependencies.cipher.decrypt({
    ciphertext: provider.clientSecretCiphertext,
    iv: provider.clientSecretIv,
  });
  if (secret === null) return failure("secret_decrypt_failed");
  const discovery = await dependencies.oidc.discover(provider.issuer);
  if (!discovery) return failure("token_exchange_failed");
  const exchanged = await dependencies.oidc.exchangeAuthorizationCode({
    tokenEndpoint: discovery.tokenEndpoint,
    code: input.code,
    codeVerifier: attempt.codeVerifier,
    redirectUri: input.redirectUri,
    clientId: provider.clientId,
    clientSecret: secret,
  });
  if (!exchanged) return failure("token_exchange_failed");
  const jwks = await dependencies.oidc.fetchJwks(discovery.jwksUri);
  if (!jwks) return failure("invalid_id_token");
  const verified = await verifyIdToken({
    idToken: exchanged.idToken,
    jwks,
    issuer: provider.issuer,
    audience: provider.clientId,
    nonce: attempt.nonce,
    nowEpochSeconds: input.nowEpochSeconds,
  });
  if (!verified.ok) return failure("invalid_id_token");
  const matches = await dependencies.users.listByTenantEmailIgnoringCase(
    attempt.tenantId,
    verified.email,
  );
  const user = matches.length === 1 ? matches[0] : undefined;
  if (!user) return failure("user_not_invited");
  userId = user.id;
  if (user.suspended) return failure("user_suspended");
  const sessionToken = randomToken();
  await dependencies.sessions.save(
    await sessionTokenHash(sessionToken),
    user.id,
    new Date(Date.parse(input.nowIso) + 12 * 60 * 60 * 1000).toISOString(),
  );
  await dependencies.audit.save({
    tenantId: attempt.tenantId,
    userId: user.id,
    action: "sso.login.success",
    detail: "",
    occurredAt: input.nowIso,
  });
  return { ok: true, userId: user.id, sessionToken };
};
