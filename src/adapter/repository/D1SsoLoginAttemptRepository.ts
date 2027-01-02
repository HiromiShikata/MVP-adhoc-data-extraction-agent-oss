import type {
  SsoLoginAttemptRecord,
  SsoLoginAttemptRepository,
} from "../../domain/usecase/adapter-interface/repository/SsoLoginAttemptRepository";
export class D1SsoLoginAttemptRepository implements SsoLoginAttemptRepository {
  constructor(private readonly database: D1Database) {}
  async save(record: SsoLoginAttemptRecord) {
    await this.database
      .prepare(
        "INSERT INTO sso_login_attempts (state_hash,tenant_id,nonce,code_verifier,binding_hash,expires_at) VALUES (?,?,?,?,?,?)",
      )
      .bind(
        record.stateHash,
        record.tenantId,
        record.nonce,
        record.codeVerifier,
        record.bindingHash,
        record.expiresAt,
      )
      .run();
  }
  async findByStateHash(stateHash: string) {
    const row = await this.database
      .prepare("SELECT * FROM sso_login_attempts WHERE state_hash=?")
      .bind(stateHash)
      .first<Record<string, unknown>>();
    return row
      ? {
          stateHash: String(row.state_hash),
          tenantId: String(row.tenant_id),
          nonce: String(row.nonce),
          codeVerifier: String(row.code_verifier),
          bindingHash: String(row.binding_hash),
          expiresAt: String(row.expires_at),
        }
      : null;
  }
  async deleteByStateHash(stateHash: string) {
    await this.database
      .prepare("DELETE FROM sso_login_attempts WHERE state_hash=?")
      .bind(stateHash)
      .run();
  }
}
