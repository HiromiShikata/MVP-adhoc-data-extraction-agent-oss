export type TenantDataCell = string | number | boolean | null;
export type TenantDataTable = {
  name: string;
  columns: string[];
  rows: TenantDataCell[][];
};
export interface TenantDataRepository {
  exportTables(tenantId: string): Promise<TenantDataTable[]>;
  deleteTenantData(tenantId: string, deletedAtIso: string): Promise<void>;
}
