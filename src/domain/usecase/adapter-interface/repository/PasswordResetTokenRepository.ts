export type PasswordResetTokenRecord = {
  id: string;
  userId: string;
  tokenHash: string;
  requestedAt: string;
  expiresAt: string;
  usedAt: string | null;
};

export interface PasswordResetTokenRepository {
  save(record: PasswordResetTokenRecord): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<PasswordResetTokenRecord | null>;
  latestRequestedAtForUser(userId: string): Promise<string | null>;
  invalidateUnusedForUser(userId: string, usedAtIso: string): Promise<void>;
  markUsed(id: string, usedAtIso: string): Promise<boolean>;
}
