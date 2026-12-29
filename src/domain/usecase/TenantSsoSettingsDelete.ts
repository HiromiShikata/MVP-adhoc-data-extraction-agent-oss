import type { AuditLogRepository } from "./adapter-interface/repository/AuditLogRepository";
import type { TenantIdentityProviderRepository } from "./adapter-interface/repository/TenantIdentityProviderRepository";

export type TenantSsoSettingsDeleteDependencies = {
  identityProviders: TenantIdentityProviderRepository;
  audit: AuditLogRepository;
};
export const deleteTenantSsoSettings = async (
  dependencies: TenantSsoSettingsDeleteDependencies,
  input: { tenantId: string; nowIso: string; actorUserId: string },
): Promise<{ ok: true }> => {
  const existing = await dependencies.identityProviders.findByTenantId(
    input.tenantId,
  );
  if (!existing) return { ok: true };
  await dependencies.identityProviders.delete(input.tenantId);
  await dependencies.audit.save({
    tenantId: input.tenantId,
    userId: input.actorUserId,
    action: "tenant.sso.delete",
    detail: JSON.stringify({
      issuer: existing.issuer,
      clientId: existing.clientId,
    }),
    occurredAt: input.nowIso,
  });
  return { ok: true };
};
