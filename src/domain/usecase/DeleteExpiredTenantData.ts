import { tenantDataPhaseAt } from "../tenant/tenantDataRetention";
import type { TenantDataRepository } from "./adapter-interface/repository/TenantDataRepository";
import type { TenantFileRepository } from "./adapter-interface/repository/TenantFileRepository";
import type { TenantRepository } from "./adapter-interface/repository/TenantRepository";

type DeleteDependencies = {
  tenants: TenantRepository;
  tenantData: TenantDataRepository;
  tenantFiles: TenantFileRepository;
};
export const deleteExpiredTenantData = async (
  dependencies: DeleteDependencies,
  nowIso: string,
) => {
  const deletedTenantIds: string[] = [];
  const errors: unknown[] = [];
  for (const tenant of await dependencies.tenants.list()) {
    try {
      if (tenantDataPhaseAt(tenant.contractEndedAt, nowIso) !== "deletable")
        continue;
      await dependencies.tenantFiles.deleteTenantFiles(tenant.id);
      await dependencies.tenantData.deleteTenantData(tenant.id, nowIso);
      deletedTenantIds.push(tenant.id);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0)
    throw new AggregateError(errors, "Tenant data deletion failed");
  return { deletedTenantIds };
};
