export interface AiUsageRepository {
  reserve?(input: {
    tenantId: string;
    questionId: string;
    monthIso: string;
    amountUsdMicros: number;
    capUsdMicros: number;
    recordedAt: string;
  }): Promise<boolean>;
  settle?(input: {
    tenantId: string;
    questionId: string;
    monthIso: string;
    costUsdMicros: number;
  }): Promise<void>;
  record(
    tenantId: string,
    questionId: string,
    costUsdMicros: number,
    recordedAt: string,
  ): Promise<void>;
  spentUsdMicrosThisMonth(tenantId: string, monthIso: string): Promise<number>;
}
