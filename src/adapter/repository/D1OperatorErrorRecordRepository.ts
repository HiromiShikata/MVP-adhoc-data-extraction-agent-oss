import type {
  OperatorErrorRecord,
  OperatorErrorRecordRepository,
} from "../../domain/operatorNotice/OperatorErrorRecordRepository";
export class D1OperatorErrorRecordRepository
  implements OperatorErrorRecordRepository
{
  constructor(private readonly database: D1Database) {}
  async save(record: OperatorErrorRecord) {
    await this.database
      .prepare(
        "INSERT INTO operator_error_records (id, occurred_at, category, detail, summarized_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        record.id,
        record.occurredAt,
        record.category,
        record.detail,
        record.summarizedAt,
      )
      .run();
  }
  async findUnsummarized() {
    const rows = await this.database
      .prepare(
        "SELECT * FROM operator_error_records WHERE summarized_at IS NULL",
      )
      .all<Record<string, unknown>>();
    return rows.results.map((row) => ({
      id: String(row.id),
      occurredAt: String(row.occurred_at),
      category: String(row.category) as OperatorErrorRecord["category"],
      detail: String(row.detail),
      summarizedAt: null,
    }));
  }
  async markSummarized(ids: string[], summarizedAt: string) {
    for (const id of ids)
      await this.database
        .prepare("UPDATE operator_error_records SET summarized_at=? WHERE id=?")
        .bind(summarizedAt, id)
        .run();
  }
}
