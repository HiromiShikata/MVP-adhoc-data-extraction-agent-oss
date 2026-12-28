import type { QuestionRecord } from "./QuestionRepository";
export interface QuestionListRepository {
  listByTenant(tenantId: string): Promise<QuestionRecord[]>;
}
