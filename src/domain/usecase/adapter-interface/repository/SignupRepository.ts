export type SignupRecord = {
  id: string;
  email: string;
  tokenHash: string;
  expiresAt: string;
  verifiedAt: string | null;
  completedAt: string | null;
};

export interface SignupRepository {
  save(record: SignupRecord): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<SignupRecord | null>;
  markVerified(id: string, verifiedAt: string): Promise<void>;
  findById(id: string): Promise<SignupRecord | null>;
  markCompleted(id: string, completedAt: string): Promise<boolean>;
}
