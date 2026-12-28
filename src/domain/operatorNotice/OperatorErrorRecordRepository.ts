import type { OperatorNoticeCategory } from "./operatorNotice";
export type OperatorErrorRecord = {
  id: string;
  occurredAt: string;
  category: OperatorNoticeCategory;
  detail: string;
  summarizedAt: string | null;
};
export interface OperatorErrorRecordRepository {
  save(record: OperatorErrorRecord): Promise<void>;
  findUnsummarized(): Promise<OperatorErrorRecord[]>;
  markSummarized(ids: string[], summarizedAt: string): Promise<void>;
}
