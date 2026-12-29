export type UserTotpSecretRecord = {
  userId: string;
  encryptedSecret: string;
  enabledAt: string | null;
  lastUsedStep: number | null;
};
export type TwoFactorChallengeRecord = {
  tokenHash: string;
  userId: string;
  mode: "verify" | "enroll";
  expiresAt: string;
  failedAttempts: number;
};
export type TwoFactorLockoutRecord = {
  userId: string;
  failedAttempts: number;
  lockedUntil: string | null;
};
export type TwoFactorAttemptReservationInput = {
  userId: string;
  nowIso: string;
  maxAttempts: number;
  lockedUntilCandidates: string[];
};

export interface TwoFactorRepository {
  findLockout(userId: string): Promise<TwoFactorLockoutRecord | null>;
  reserveTwoFactorAttempt(
    input: TwoFactorAttemptReservationInput,
  ): Promise<number | null>;
  clearLockout(userId: string): Promise<void>;
  findSecretByUserId(userId: string): Promise<UserTotpSecretRecord | null>;
  saveSecret(record: UserTotpSecretRecord): Promise<void>;
  deleteSecret(userId: string): Promise<void>;
  replaceRecoveryCodes(userId: string, codeHashes: string[]): Promise<void>;
  consumeRecoveryCode(userId: string, codeHash: string): Promise<boolean>;
  saveChallenge(record: TwoFactorChallengeRecord): Promise<void>;
  findChallengeByTokenHash(
    tokenHash: string,
  ): Promise<TwoFactorChallengeRecord | null>;
  updateChallenge(record: TwoFactorChallengeRecord): Promise<void>;
  deleteChallenge(tokenHash: string): Promise<void>;
}
