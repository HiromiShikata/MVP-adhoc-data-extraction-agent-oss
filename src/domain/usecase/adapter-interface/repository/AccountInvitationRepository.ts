export type InvitationRecord = {
  id: string;
  tenantId: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
};

export interface AccountInvitationRepository {
  save(invitation: InvitationRecord): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<InvitationRecord | null>;
  markUsed(id: string, usedAtIso: string): Promise<void>;
  listByTenant?(tenantId: string): Promise<InvitationRecord[]>;
}
