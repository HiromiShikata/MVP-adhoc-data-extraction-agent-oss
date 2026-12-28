import type {
  AnswerRecord,
  QuestionRecord,
  QuestionRepository,
} from "../../domain/usecase/adapter-interface/repository/QuestionRepository";
export class D1QuestionRepository implements QuestionRepository {
  constructor(private readonly database: D1Database) {}
  async save(question: QuestionRecord) {
    await this.database
      .prepare(
        "INSERT INTO questions (id,tenant_id,asked_by_user_id,question_text,asked_at) VALUES (?,?,?,?,?)",
      )
      .bind(
        question.id,
        question.tenantId,
        question.userId,
        question.text,
        question.createdAt,
      )
      .run();
  }
  async saveAnswer(answer: AnswerRecord) {
    await this.database
      .prepare(
        "INSERT INTO answers (id,tenant_id,question_id,status,columns_json,rows_json,sql_text,definitions_json,cost_usd_micros,created_at) SELECT ?,tenant_id,?,'answered',?,?,?,?,?,? FROM questions WHERE id=?",
      )
      .bind(
        `${answer.questionId}-answer`,
        answer.questionId,
        JSON.stringify(answer.columns),
        JSON.stringify(answer.rows),
        answer.sqlText,
        JSON.stringify(answer.definitions),
        answer.costUsdMicros,
        answer.createdAt,
        answer.questionId,
      )
      .run();
  }
  async findAnswerByQuestionId(questionId: string) {
    const row = await this.database
      .prepare("SELECT * FROM answers WHERE question_id=?")
      .bind(questionId)
      .first<Record<string, unknown>>();
    if (!row) return null;
    return {
      questionId,
      columns: JSON.parse(String(row.columns_json)) as string[],
      rows: JSON.parse(String(row.rows_json)) as AnswerRecord["rows"],
      sqlText: String(row.sql_text),
      definitions: JSON.parse(String(row.definitions_json)) as string[],
      costUsdMicros: Number(row.cost_usd_micros),
      createdAt: String(row.created_at),
    };
  }
  async listByTenant(tenantId: string) {
    const rows = await this.database
      .prepare(
        "SELECT q.*, CASE WHEN a.question_id IS NOT NULL THEN 'answered' WHEN s.question_id IS NOT NULL THEN 'escalated' ELSE 'pending' END AS question_status FROM questions q LEFT JOIN answers a ON a.question_id=q.id LEFT JOIN spot_support_requests s ON s.question_id=q.id WHERE q.tenant_id=? ORDER BY q.asked_at DESC",
      )
      .bind(tenantId)
      .all<Record<string, unknown>>();
    return rows.results.map((row) => ({
      id: String(row.id),
      tenantId: String(row.tenant_id),
      userId: String(row.asked_by_user_id),
      text: String(row.question_text),
      createdAt: String(row.asked_at),
      status: String(row.question_status) as QuestionRecord["status"],
    }));
  }
}
