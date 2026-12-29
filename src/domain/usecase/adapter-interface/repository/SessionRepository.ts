export interface SessionRepository {
  save(tokenHash: string, userId: string, expiresAt: string): Promise<void>;
  findUserIdByTokenHash(tokenHash: string): Promise<string | null>;
  revoke(tokenHash: string): Promise<void>;
  revokeAllForUser(userId: string): Promise<void>;
}
