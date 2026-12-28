import type { SecretCipherPort } from "./adapter-interface/crypto/SecretCipherPort";
import type { OidcProviderPort } from "./adapter-interface/oidc/OidcProviderPort";
import type { AuditLogRepository } from "./adapter-interface/repository/AuditLogRepository";
import type { TenantIdentityProviderRepository } from "./adapter-interface/repository/TenantIdentityProviderRepository";

export type TenantSsoSettingsSaveDependencies = {
  identityProviders: TenantIdentityProviderRepository;
  cipher: SecretCipherPort;
  oidc: OidcProviderPort;
  audit: AuditLogRepository;
};
export const saveTenantSsoSettings = async (
  dependencies: TenantSsoSettingsSaveDependencies,
  input: {
    tenantId: string;
    issuer: string;
    clientId: string;
    clientSecret: string | null;
    enforceSso: boolean;
    nowIso: string;
    actorUserId: string;
  },
): Promise<
  | { ok: true }
  | {
      ok: false;
      reason:
        | "invalid_issuer"
        | "issuer_unreachable"
        | "client_secret_required";
    }
> => {
  if (!input.issuer.startsWith("https://"))
    return { ok: false, reason: "invalid_issuer" };
  const discovery = await dependencies.oidc.discover(input.issuer);
  if (!discovery) return { ok: false, reason: "issuer_unreachable" };
  if (discovery.issuer !== input.issuer)
    return { ok: false, reason: "invalid_issuer" };
  const existing = await dependencies.identityProviders.findByTenantId(
    input.tenantId,
  );
  let encrypted = existing
    ? {
        ciphertext: existing.clientSecretCiphertext,
        iv: existing.clientSecretIv,
      }
    : null;
  if (input.clientSecret !== null)
    encrypted = await dependencies.cipher.encrypt(input.clientSecret);
  if (!encrypted) return { ok: false, reason: "client_secret_required" };
  await dependencies.identityProviders.save({
    tenantId: input.tenantId,
    issuer: input.issuer,
    clientId: input.clientId,
    clientSecretCiphertext: encrypted.ciphertext,
    clientSecretIv: encrypted.iv,
    enforceSso: input.enforceSso,
    updatedAt: input.nowIso,
  });
  await dependencies.audit.save({
    tenantId: input.tenantId,
    userId: input.actorUserId,
    action: "tenant.sso.update",
    detail: JSON.stringify({
      issuer: input.issuer,
      clientId: input.clientId,
      enforceSso: input.enforceSso,
    }),
    occurredAt: input.nowIso,
  });
  return { ok: true };
};
