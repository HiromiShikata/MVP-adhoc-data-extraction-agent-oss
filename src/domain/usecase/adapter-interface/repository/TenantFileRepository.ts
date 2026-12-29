export interface TenantFileRepository {
  deleteTenantFiles(tenantId: string): Promise<number>;
}
