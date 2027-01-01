import type {
  SignupRecord,
  SignupRepository,
} from "../../domain/usecase/adapter-interface/repository/SignupRepository";

export class D1SignupRepository implements SignupRepository {
  constructor(private readonly database: D1Database) {}
  private async tokenHash(token: string) {
    return Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
      ),
      (byte) => byte.toString(16).padStart(2, "0"),
    ).join("");
  }
  private map(row: Record<string, unknown>): SignupRecord {
    return {
      id: String(row.id),
      email: String(row.email),
      tokenHash: String(row.token_hash),
      expiresAt: String(row.expires_at),
      verifiedAt: row.verified_at as string | null,
      completedAt: row.completed_at as string | null,
    };
  }
  async save(record: SignupRecord) {
    await this.database
      .prepare(
        "INSERT INTO signups (id,email,token_hash,expires_at,verified_at,completed_at,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,token_hash=excluded.token_hash,expires_at=excluded.expires_at,verified_at=excluded.verified_at,completed_at=excluded.completed_at",
      )
      .bind(
        record.id,
        record.email,
        record.tokenHash,
        record.expiresAt,
        record.verifiedAt,
        record.completedAt,
        new Date().toISOString(),
      )
      .run();
  }
  async findByTokenHash(tokenHash: string) {
    const hashedToken = await this.tokenHash(tokenHash);
    const row = await this.database
      .prepare("SELECT * FROM signups WHERE token_hash=?")
      .bind(hashedToken)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async findById(id: string) {
    const row = await this.database
      .prepare("SELECT * FROM signups WHERE id=?")
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async markVerified(id: string, verifiedAt: string) {
    await this.database
      .prepare("UPDATE signups SET verified_at=? WHERE id=?")
      .bind(verifiedAt, id)
      .run();
  }
  async markCompleted(id: string, completedAt: string) {
    const result = await this.database
      .prepare(
        "UPDATE signups SET completed_at=? WHERE id=? AND completed_at IS NULL",
      )
      .bind(completedAt, id)
      .run();
    return result.meta.changes === 1;
  }
}
