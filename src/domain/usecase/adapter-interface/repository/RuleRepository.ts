export type RuleRecord = { id: string; tenantId: string; description: string };
export interface RuleRepository {
  save(value: RuleRecord): Promise<void>;
  listByTenant(tenantId: string): Promise<RuleRecord[]>;
}
