export type TenantRecord = {
  id: string;
  name: string;
  suspended: boolean;
  monthlyAiCapUsdMicros: number;
  contractEndedAt: string | null;
  notifyEmail?: string | null;
  showCitations?: boolean;
  blankRatioThreshold?: number;
};
export interface TenantRepository {
  save(value: TenantRecord): Promise<void>;
  findById(id: string): Promise<TenantRecord | null>;
  list(): Promise<TenantRecord[]>;
}
