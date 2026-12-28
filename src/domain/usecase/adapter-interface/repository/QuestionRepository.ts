export type QuestionRecord = {
  id: string;
  tenantId: string;
  userId: string;
  text: string;
  createdAt: string;
  status?: "pending" | "answered" | "escalated";
};

export type AnswerRecord = {
  questionId: string;
  columns: string[];
  definitions: string[];
  rows: Record<string, string | number | null>[];
  sqlText: string;
  costUsdMicros: number;
  createdAt: string;
};

export interface QuestionRepository {
  save(question: QuestionRecord): Promise<void>;
  saveAnswer(answer: AnswerRecord): Promise<void>;
  findAnswerByQuestionId(questionId: string): Promise<AnswerRecord | null>;
}
