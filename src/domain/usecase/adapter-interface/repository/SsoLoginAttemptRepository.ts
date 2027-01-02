export type SsoLoginAttemptRecord = {
  stateHash: string;
  tenantId: string;
  nonce: string;
  codeVerifier: string;
  bindingHash: string;
  expiresAt: string;
};

export interface SsoLoginAttemptRepository {
  save(record: SsoLoginAttemptRecord): Promise<void>;
  findByStateHash(stateHash: string): Promise<SsoLoginAttemptRecord | null>;
  deleteByStateHash(stateHash: string): Promise<void>;
}
