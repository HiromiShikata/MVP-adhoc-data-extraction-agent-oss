export interface AiUsageRepository {
  record(
    tenantId: string,
    questionId: string,
    costUsdMicros: number,
    recordedAt: string,
  ): Promise<void>;
  spentUsdMicrosThisMonth(tenantId: string, monthIso: string): Promise<number>;
}
