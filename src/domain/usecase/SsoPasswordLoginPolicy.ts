import type { TenantIdentityProviderRepository } from "./adapter-interface/repository/TenantIdentityProviderRepository";
export const isPasswordLoginBlockedBySso = async (
  dependencies: { identityProviders: TenantIdentityProviderRepository },
  input: { tenantId: string | null; isSuperAdmin: boolean },
): Promise<boolean> => {
  if (input.isSuperAdmin || input.tenantId === null) return false;
  const provider = await dependencies.identityProviders.findByTenantId(
    input.tenantId,
  );
  return provider?.enforceSso === true;
};
