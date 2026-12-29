export type TenantIdentityProviderRecord = {
  tenantId: string;
  issuer: string;
  clientId: string;
  clientSecretCiphertext: string;
  clientSecretIv: string;
  enforceSso: boolean;
  updatedAt: string;
};

export interface TenantIdentityProviderRepository {
  findByTenantId(
    tenantId: string,
  ): Promise<TenantIdentityProviderRecord | null>;
  save(record: TenantIdentityProviderRecord): Promise<void>;
  delete(tenantId: string): Promise<void>;
}
