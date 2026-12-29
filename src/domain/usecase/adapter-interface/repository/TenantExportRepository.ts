import type { TenantExport } from "../../../tenant/tenantExport";

export interface TenantExportRepository {
  save(tenantExport: TenantExport): Promise<void>;
  findById(tenantId: string, exportId: string): Promise<TenantExport | null>;
  listByTenant(tenantId: string): Promise<TenantExport[]>;
}
