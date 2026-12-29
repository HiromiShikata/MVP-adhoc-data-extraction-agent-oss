import type {
  PasswordResetTokenRecord,
  PasswordResetTokenRepository,
} from "../../domain/usecase/adapter-interface/repository/PasswordResetTokenRepository";

export class D1PasswordResetTokenRepository
  implements PasswordResetTokenRepository
{
  constructor(private readonly database: D1Database) {}
  private map(row: Record<string, unknown>): PasswordResetTokenRecord {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      tokenHash: String(row.token_hash),
      requestedAt: String(row.requested_at),
      expiresAt: String(row.expires_at),
      usedAt: row.used_at === null ? null : String(row.used_at),
    };
  }
  async save(record: PasswordResetTokenRecord) {
    await this.database
      .prepare(
        "INSERT INTO password_reset_tokens (id,user_id,token_hash,requested_at,expires_at,used_at) VALUES (?,?,?,?,?,?)",
      )
      .bind(
        record.id,
        record.userId,
        record.tokenHash,
        record.requestedAt,
        record.expiresAt,
        record.usedAt,
      )
      .run();
  }
  async findByTokenHash(tokenHash: string) {
    const row = await this.database
      .prepare("SELECT * FROM password_reset_tokens WHERE token_hash=?")
      .bind(tokenHash)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async latestRequestedAtForUser(userId: string) {
    const row = await this.database
      .prepare(
        "SELECT requested_at FROM password_reset_tokens WHERE user_id=? ORDER BY requested_at DESC LIMIT 1",
      )
      .bind(userId)
      .first<{ requested_at: string }>();
    return row?.requested_at ?? null;
  }
  async invalidateUnusedForUser(userId: string, usedAtIso: string) {
    await this.database
      .prepare(
        "UPDATE password_reset_tokens SET used_at=? WHERE user_id=? AND used_at IS NULL",
      )
      .bind(usedAtIso, userId)
      .run();
  }
  async markUsed(id: string, usedAtIso: string) {
    const result = await this.database
      .prepare(
        "UPDATE password_reset_tokens SET used_at=? WHERE id=? AND used_at IS NULL",
      )
      .bind(usedAtIso, id)
      .run();
    return result.meta.changes === 1;
  }
}
