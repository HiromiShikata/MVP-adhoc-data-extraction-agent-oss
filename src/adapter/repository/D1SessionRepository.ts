import type { SessionRepository } from "../../domain/usecase/adapter-interface/repository/SessionRepository";
export class D1SessionRepository implements SessionRepository {
  constructor(private readonly database: D1Database) {}
  async save(tokenHash: string, userId: string, expiresAt: string) {
    await this.database
      .prepare(
        "INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)",
      )
      .bind(tokenHash, userId, expiresAt)
      .run();
  }
  async findUserIdByTokenHash(tokenHash: string) {
    const row = await this.database
      .prepare(
        "SELECT user_id FROM sessions WHERE token_hash=? AND expires_at > ?",
      )
      .bind(tokenHash, new Date().toISOString())
      .first<{ user_id: string }>();
    return row?.user_id ?? null;
  }
  async revoke(tokenHash: string) {
    await this.database
      .prepare("DELETE FROM sessions WHERE token_hash=?")
      .bind(tokenHash)
      .run();
  }
  async revokeAllForUser(userId: string) {
    await this.database
      .prepare("DELETE FROM sessions WHERE user_id=?")
      .bind(userId)
      .run();
  }
}
