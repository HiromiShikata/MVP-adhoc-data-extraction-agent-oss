export interface AiCapNoticeRepository {
  claim(input: {
    tenantId: string;
    monthIso: string;
    claimedAt: string;
  }): Promise<"claimed" | "already_claimed">;
  release(input: { tenantId: string; monthIso: string }): Promise<void>;
}
