export type SpotSupportRequestRecord = {
  id: string;
  tenantId: string;
  questionId: string;
  reason: string;
  status: "open" | "resolved";
  createdAt: string;
  questionText?: string;
};

export interface SpotSupportRequestRepository {
  save(request: SpotSupportRequestRecord): Promise<void>;
  findById(id: string): Promise<SpotSupportRequestRecord | null>;
}
