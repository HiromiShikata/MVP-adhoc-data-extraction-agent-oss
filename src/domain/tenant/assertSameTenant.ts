export type TenantAssertionOptions = {
  isSuperAdmin?: boolean;
};

export const assertSameTenant = (
  userTenantId: string | null,
  resourceTenantId: string,
  options: TenantAssertionOptions = {},
): void => {
  if (!options.isSuperAdmin && userTenantId !== resourceTenantId)
    throw new Error("Tenant mismatch");
};
