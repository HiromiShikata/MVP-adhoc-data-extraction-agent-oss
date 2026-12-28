import type { UserRecord } from "../usecase/adapter-interface/repository/UserRepository";

export type PublicUser = {
  id: string;
  tenantId: string | null;
  email: string;
  displayName: string;
  isSuperAdmin: boolean;
  suspended: boolean;
};

export const toPublicUser = (user: UserRecord): PublicUser => ({
  id: user.id,
  tenantId: user.tenantId,
  email: user.email,
  displayName: user.displayName,
  isSuperAdmin: user.isSuperAdmin,
  suspended: user.suspended,
});
