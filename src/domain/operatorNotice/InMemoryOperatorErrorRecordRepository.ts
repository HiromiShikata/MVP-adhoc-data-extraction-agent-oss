import type {
  OperatorErrorRecord,
  OperatorErrorRecordRepository,
} from "./OperatorErrorRecordRepository";
export class InMemoryOperatorErrorRecordRepository
  implements OperatorErrorRecordRepository
{
  readonly records: OperatorErrorRecord[];
  constructor(records: OperatorErrorRecord[] = []) {
    this.records = records.map((record) => ({ ...record }));
  }
  async save(record: OperatorErrorRecord) {
    this.records.push({ ...record });
  }
  async findUnsummarized() {
    return this.records
      .filter((record) => record.summarizedAt === null)
      .map((record) => ({ ...record }));
  }
  async markSummarized(ids: string[], summarizedAt: string) {
    for (const record of this.records)
      if (ids.includes(record.id)) record.summarizedAt = summarizedAt;
  }
}
