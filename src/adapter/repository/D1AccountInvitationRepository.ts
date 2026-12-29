import { invitationTokenHash } from "../../domain/invitation/invitationTokenHash";
import type { PasswordHasher } from "../../domain/password/passwordHash";
import type {
  AccountInvitationRepository,
  InvitationRecord,
} from "../../domain/usecase/adapter-interface/repository/AccountInvitationRepository";
export class D1AccountInvitationRepository
  implements AccountInvitationRepository
{
  constructor(
    private readonly database: D1Database,
    private readonly passwordHasher: Pick<PasswordHasher, "verifyPassword">,
  ) {}
  private map(r: Record<string, unknown>): InvitationRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      userId: String(r.user_id),
      tokenHash: String(r.token_hash),
      expiresAt: String(r.expires_at),
      usedAt: r.used_at === null ? null : String(r.used_at),
    };
  }
  async save(v: InvitationRecord) {
    await this.database
      .prepare(
        "INSERT INTO account_invitations (id,tenant_id,user_id,token_hash,expires_at,used_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET used_at=excluded.used_at",
      )
      .bind(v.id, v.tenantId, v.userId, v.tokenHash, v.expiresAt, v.usedAt)
      .run();
  }
  async findByTokenHash(rawToken: string) {
    const tokenHash = await invitationTokenHash(rawToken);
    const r = await this.database
      .prepare("SELECT * FROM account_invitations WHERE token_hash=?")
      .bind(tokenHash)
      .first<Record<string, unknown>>();
    if (r) return this.map(r);
    const rows = await this.database
      .prepare(
        "SELECT * FROM account_invitations WHERE token_hash NOT LIKE 'sha256:%' AND used_at IS NULL AND expires_at > ? ORDER BY expires_at ASC, id ASC",
      )
      .bind(new Date().toISOString())
      .all<Record<string, unknown>>();
    for (const row of rows.results)
      if (
        await this.passwordHasher.verifyPassword(
          rawToken,
          String(row.token_hash),
        )
      )
        return this.map(row);
    return null;
  }
  async markUsed(id: string, at: string) {
    await this.database
      .prepare("UPDATE account_invitations SET used_at=? WHERE id=?")
      .bind(at, id)
      .run();
  }
  async listByTenant(tenantId: string) {
    const rows = await this.database
      .prepare(
        "SELECT * FROM account_invitations WHERE tenant_id=? ORDER BY expires_at DESC",
      )
      .bind(tenantId)
      .all<Record<string, unknown>>();
    return rows.results.map((row) => this.map(row));
  }
}
