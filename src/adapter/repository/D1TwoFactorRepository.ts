import type {
  TwoFactorAttemptReservationInput,
  TwoFactorChallengeRecord,
  TwoFactorRepository,
  UserTotpSecretRecord,
} from "../../domain/usecase/adapter-interface/repository/TwoFactorRepository";
export class D1TwoFactorRepository implements TwoFactorRepository {
  constructor(private readonly database: D1Database) {}
  async findSecretByUserId(userId: string) {
    const row = await this.database
      .prepare("SELECT * FROM user_totp_secrets WHERE user_id=?")
      .bind(userId)
      .first<Record<string, unknown>>();
    return row
      ? {
          userId: String(row.user_id),
          encryptedSecret: String(row.encrypted_secret),
          enabledAt: row.enabled_at === null ? null : String(row.enabled_at),
          lastUsedStep:
            row.last_used_step === null ? null : Number(row.last_used_step),
        }
      : null;
  }
  async saveSecret(record: UserTotpSecretRecord) {
    await this.database
      .prepare(
        "INSERT INTO user_totp_secrets (user_id,encrypted_secret,enabled_at,last_used_step) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET encrypted_secret=excluded.encrypted_secret,enabled_at=excluded.enabled_at,last_used_step=excluded.last_used_step",
      )
      .bind(
        record.userId,
        record.encryptedSecret,
        record.enabledAt,
        record.lastUsedStep,
      )
      .run();
  }
  async deleteSecret(userId: string) {
    await this.database.batch([
      this.database
        .prepare("DELETE FROM user_totp_secrets WHERE user_id=?")
        .bind(userId),
      this.database
        .prepare("DELETE FROM two_factor_recovery_codes WHERE user_id=?")
        .bind(userId),
    ]);
  }
  async replaceRecoveryCodes(userId: string, codeHashes: string[]) {
    await this.database.batch([
      this.database
        .prepare("DELETE FROM two_factor_recovery_codes WHERE user_id=?")
        .bind(userId),
      ...codeHashes.map((codeHash) =>
        this.database
          .prepare(
            "INSERT INTO two_factor_recovery_codes (user_id,code_hash) VALUES (?,?)",
          )
          .bind(userId, codeHash),
      ),
    ]);
  }
  async consumeRecoveryCode(userId: string, codeHash: string) {
    const result = await this.database
      .prepare(
        "DELETE FROM two_factor_recovery_codes WHERE user_id=? AND code_hash=?",
      )
      .bind(userId, codeHash)
      .run();
    return result.meta.changes === 1;
  }
  async findLockout(userId: string) {
    const row = await this.database
      .prepare("SELECT * FROM two_factor_lockouts WHERE user_id=?")
      .bind(userId)
      .first<Record<string, unknown>>();
    return row
      ? {
          userId: String(row.user_id),
          failedAttempts: Number(row.failed_attempts),
          lockedUntil:
            row.locked_until === null ? null : String(row.locked_until),
        }
      : null;
  }
  async reserveTwoFactorAttempt(input: TwoFactorAttemptReservationInput) {
    const lockedUntilCandidates = JSON.stringify(input.lockedUntilCandidates);
    const row = await this.database
      .prepare(
        "INSERT INTO two_factor_lockouts (user_id,failed_attempts,lock_count,locked_until) VALUES (?,1,CASE WHEN 1>=? THEN 1 ELSE 0 END,CASE WHEN 1>=? THEN json_extract(?,'$[0]') END) ON CONFLICT(user_id) DO UPDATE SET failed_attempts=two_factor_lockouts.failed_attempts+1,lock_count=CASE WHEN two_factor_lockouts.failed_attempts+1>=? THEN two_factor_lockouts.lock_count+1 ELSE two_factor_lockouts.lock_count END,locked_until=CASE WHEN two_factor_lockouts.failed_attempts+1>=? THEN json_extract(?,'$['||MIN(two_factor_lockouts.lock_count,json_array_length(?)-1)||']') ELSE two_factor_lockouts.locked_until END WHERE two_factor_lockouts.locked_until IS NULL OR two_factor_lockouts.locked_until<=? RETURNING failed_attempts",
      )
      .bind(
        input.userId,
        input.maxAttempts,
        input.maxAttempts,
        lockedUntilCandidates,
        input.maxAttempts,
        input.maxAttempts,
        lockedUntilCandidates,
        lockedUntilCandidates,
        input.nowIso,
      )
      .first<Record<string, unknown>>();
    return row ? Number(row.failed_attempts) : null;
  }
  async clearLockout(userId: string) {
    await this.database
      .prepare(
        "INSERT INTO two_factor_lockouts (user_id,failed_attempts,lock_count,locked_until) VALUES (?,0,0,NULL) ON CONFLICT(user_id) DO UPDATE SET failed_attempts=0,lock_count=0,locked_until=NULL",
      )
      .bind(userId)
      .run();
  }
  async saveChallenge(record: TwoFactorChallengeRecord) {
    await this.database
      .prepare(
        "INSERT INTO two_factor_challenges (token_hash,user_id,mode,expires_at,failed_attempts) VALUES (?,?,?,?,?) ON CONFLICT(token_hash) DO UPDATE SET user_id=excluded.user_id,mode=excluded.mode,expires_at=excluded.expires_at,failed_attempts=excluded.failed_attempts",
      )
      .bind(
        record.tokenHash,
        record.userId,
        record.mode,
        record.expiresAt,
        record.failedAttempts,
      )
      .run();
  }
  async findChallengeByTokenHash(tokenHash: string) {
    const row = await this.database
      .prepare("SELECT * FROM two_factor_challenges WHERE token_hash=?")
      .bind(tokenHash)
      .first<Record<string, unknown>>();
    return row
      ? {
          tokenHash: String(row.token_hash),
          userId: String(row.user_id),
          mode: String(row.mode) as "verify" | "enroll",
          expiresAt: String(row.expires_at),
          failedAttempts: Number(row.failed_attempts),
        }
      : null;
  }
  async updateChallenge(record: TwoFactorChallengeRecord) {
    await this.saveChallenge(record);
  }
  async deleteChallenge(tokenHash: string) {
    await this.database
      .prepare("DELETE FROM two_factor_challenges WHERE token_hash=?")
      .bind(tokenHash)
      .run();
  }
}
