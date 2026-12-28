export type TermRecord = {
  id: string;
  tenantId: string;
  name: string;
  definition: string;
};
export interface TermRepository {
  save(value: TermRecord): Promise<void>;
  listByTenant(tenantId: string): Promise<TermRecord[]>;
}
