import type { SpotSupportRequestRecord } from "./SpotSupportRequestRepository";
export interface SpotSupportListRepository {
  listByTenant(tenantId: string): Promise<SpotSupportRequestRecord[]>;
}
