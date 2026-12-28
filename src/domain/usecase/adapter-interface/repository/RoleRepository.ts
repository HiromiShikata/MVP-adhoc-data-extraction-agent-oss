export type RoleGrant = { code: string; dataSourceId: string | null };
export type RoleRecord = {
  id: string;
  tenantId: string;
  name: string;
  grants: RoleGrant[];
  isOwner?: boolean;
};
export interface RoleRepository {
  save(value: RoleRecord): Promise<void>;
  findById(id: string): Promise<RoleRecord | null>;
  listByTenant(tenantId: string): Promise<RoleRecord[]>;
  listForUser(userId: string): Promise<RoleRecord[]>;
  assign(userId: string, roleId: string): Promise<void>;
  unassign?(userId: string, roleId: string): Promise<void>;
}
