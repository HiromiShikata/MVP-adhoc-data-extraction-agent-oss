export interface StripeEventRepository {
  hasApplied(eventId: string): Promise<boolean>;
  markApplied(eventId: string, appliedAtIso: string): Promise<void>;
}
