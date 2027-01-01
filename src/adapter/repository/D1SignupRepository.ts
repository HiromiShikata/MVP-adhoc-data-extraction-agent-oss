import type {
  SignupRecord,
  SignupRepository,
} from "../../domain/usecase/adapter-interface/repository/SignupRepository";

export class D1SignupRepository implements SignupRepository {
  constructor(private readonly database: D1Database) {}
  private map(row: Record<string, unknown>): SignupRecord {
    return {
      id: String(row.id),
      email: String(row.email),
      codeHash: String(row.code_hash),
      failedAttempts: Number(row.failed_attempts),
      expiresAt: String(row.expires_at),
      verifiedAt: row.verified_at as string | null,
      completedAt: row.completed_at as string | null,
    };
  }
  async save(record: SignupRecord) {
    await this.database
      .prepare(
        "INSERT INTO signups (id,email,code_hash,failed_attempts,expires_at,verified_at,completed_at,created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,code_hash=excluded.code_hash,failed_attempts=excluded.failed_attempts,expires_at=excluded.expires_at,verified_at=excluded.verified_at,completed_at=excluded.completed_at",
      )
      .bind(
        record.id,
        record.email,
        record.codeHash,
        record.failedAttempts,
        record.expiresAt,
        record.verifiedAt,
        record.completedAt,
        new Date().toISOString(),
      )
      .run();
  }
  async findById(id: string) {
    const row = await this.database
      .prepare("SELECT * FROM signups WHERE id=?")
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async incrementFailedAttempts(id: string) {
    const row = await this.database
      .prepare(
        "UPDATE signups SET failed_attempts=failed_attempts+1 WHERE id=? RETURNING failed_attempts",
      )
      .bind(id)
      .first<{ failed_attempts: number }>();
    return row ? Number(row.failed_attempts) : 0;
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
  async releaseCompletion(id: string, completedAt: string) {
    await this.database
      .prepare(
        "UPDATE signups SET completed_at=NULL WHERE id=? AND completed_at=?",
      )
      .bind(id, completedAt)
      .run();
  }
}
