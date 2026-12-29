import type {
  TenantIdentityProviderRecord,
  TenantIdentityProviderRepository,
} from "../../domain/usecase/adapter-interface/repository/TenantIdentityProviderRepository";
export class D1TenantIdentityProviderRepository
  implements TenantIdentityProviderRepository
{
  constructor(private readonly database: D1Database) {}
  async findByTenantId(tenantId: string) {
    const row = await this.database
      .prepare("SELECT * FROM tenant_identity_providers WHERE tenant_id=?")
      .bind(tenantId)
      .first<Record<string, unknown>>();
    return row
      ? {
          tenantId: String(row.tenant_id),
          issuer: String(row.issuer),
          clientId: String(row.client_id),
          clientSecretCiphertext: String(row.client_secret_ciphertext),
          clientSecretIv: String(row.client_secret_iv),
          enforceSso: Number(row.enforce_sso) === 1,
          updatedAt: String(row.updated_at),
        }
      : null;
  }
  async save(record: TenantIdentityProviderRecord) {
    await this.database
      .prepare(
        "INSERT INTO tenant_identity_providers (tenant_id,issuer,client_id,client_secret_ciphertext,client_secret_iv,enforce_sso,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(tenant_id) DO UPDATE SET issuer=excluded.issuer,client_id=excluded.client_id,client_secret_ciphertext=excluded.client_secret_ciphertext,client_secret_iv=excluded.client_secret_iv,enforce_sso=excluded.enforce_sso,updated_at=excluded.updated_at",
      )
      .bind(
        record.tenantId,
        record.issuer,
        record.clientId,
        record.clientSecretCiphertext,
        record.clientSecretIv,
        record.enforceSso ? 1 : 0,
        record.updatedAt,
      )
      .run();
  }
  async delete(tenantId: string) {
    await this.database
      .prepare("DELETE FROM tenant_identity_providers WHERE tenant_id=?")
      .bind(tenantId)
      .run();
  }
}
