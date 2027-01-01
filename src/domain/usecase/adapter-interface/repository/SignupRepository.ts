export type SignupRecord = {
  id: string;
  email: string;
  codeHash: string;
  failedAttempts: number;
  expiresAt: string;
  verifiedAt: string | null;
  completedAt: string | null;
};

export interface SignupRepository {
  save(record: SignupRecord): Promise<void>;
  findById(id: string): Promise<SignupRecord | null>;
  incrementFailedAttempts(id: string): Promise<number>;
  markVerified(id: string, verifiedAt: string): Promise<void>;
  markCompleted(id: string, completedAt: string): Promise<boolean>;
  releaseCompletion(id: string, completedAt: string): Promise<void>;
}
