export type UserRecord = {
  id: string;
  tenantId: string | null;
  email: string;
  displayName: string;
  passwordHash: string | null;
  isSuperAdmin: boolean;
  suspended: boolean;
  role?: string;
};

export interface UserRepository {
  findByEmail(email: string): Promise<UserRecord | null>;
  listByTenantEmailIgnoringCase(
    tenantId: string,
    email: string,
  ): Promise<UserRecord[]>;
  findById(id: string): Promise<UserRecord | null>;
  save(user: UserRecord): Promise<void>;
  listByTenant?(tenantId: string): Promise<UserRecord[]>;
}
