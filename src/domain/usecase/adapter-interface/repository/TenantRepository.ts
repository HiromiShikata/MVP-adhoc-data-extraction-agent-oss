export type TenantRecord = {
  id: string;
  name: string;
  suspended: boolean;
  monthlyAiCapUsdMicros: number;
  notifyEmail?: string | null;
  showCitations?: boolean;
  blankRatioThreshold?: number;
  agreedTermsVersion?: string;
  termsAgreedAt?: string;
};
export interface TenantRepository {
  save(value: TenantRecord): Promise<void>;
  findById(id: string): Promise<TenantRecord | null>;
  list(): Promise<TenantRecord[]>;
}
