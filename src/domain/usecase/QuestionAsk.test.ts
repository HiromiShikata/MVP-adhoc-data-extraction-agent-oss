import { describe, expect, it } from "vitest";
import { usdMicrosForUsage } from "../cost/aiCost";
import type {
  ModelMessage,
  ModelPort,
  ModelTool,
  ModelTurn,
} from "./adapter-interface/model/ModelPort";
import type { AiUsageRepository } from "./adapter-interface/repository/AiUsageRepository";
import type { AuditLogRepository } from "./adapter-interface/repository/AuditLogRepository";
import type {
  DataSourceRecord,
  DataSourceRepository,
} from "./adapter-interface/repository/DataSourceRepository";
import type {
  ImportedRowRecord,
  ImportedRowRepository,
} from "./adapter-interface/repository/ImportedRowRepository";
import type {
  AnswerRecord,
  QuestionRecord,
  QuestionRepository,
} from "./adapter-interface/repository/QuestionRepository";
import type {
  SpotSupportRequestRecord,
  SpotSupportRequestRepository,
} from "./adapter-interface/repository/SpotSupportRequestRepository";
import type { SqlExecutorPort } from "./adapter-interface/sql/SqlExecutorPort";
import { askQuestion } from "./QuestionAsk";

type ModelResponse = ModelTurn;

class InMemoryQuestionRepository implements QuestionRepository {
  readonly questions: QuestionRecord[] = [];
  readonly answers: AnswerRecord[] = [];
  async save(question: QuestionRecord) {
    this.questions.push(question);
  }
  async saveAnswer(answer: AnswerRecord) {
    this.answers.push(answer);
  }
  async findAnswerByQuestionId(questionId: string) {
    return (
      this.answers.find((answer) => answer.questionId === questionId) ?? null
    );
  }
}

class InMemorySpotSupportRequestRepository
  implements SpotSupportRequestRepository
{
  readonly requests: SpotSupportRequestRecord[] = [];
  async save(request: SpotSupportRequestRecord) {
    this.requests.push(request);
  }
  async findById(id: string) {
    return this.requests.find((request) => request.id === id) ?? null;
  }
}

class InMemoryAiUsageRepository implements AiUsageRepository {
  spent = 0;
  readonly records: {
    tenantId: string;
    questionId: string;
    costUsdMicros: number;
    recordedAt: string;
  }[] = [];
  async record(
    tenantId: string,
    questionId: string,
    costUsdMicros: number,
    recordedAt: string,
  ) {
    this.records.push({ tenantId, questionId, costUsdMicros, recordedAt });
  }
  async spentUsdMicrosThisMonth() {
    return this.spent;
  }
}

class InMemoryAuditLogRepository implements AuditLogRepository {
  readonly entries: {
    tenantId: string | null;
    userId: string | null;
    action: string;
    detail: string;
    occurredAt: string;
  }[] = [];
  async save(entry: {
    tenantId: string | null;
    userId: string | null;
    action: string;
    detail: string;
    occurredAt: string;
  }) {
    this.entries.push(entry);
  }
}

class InMemoryDataSourceRepository implements DataSourceRepository {
  constructor(readonly sources: DataSourceRecord[]) {}
  async save(source: DataSourceRecord) {
    this.sources.push(source);
  }
  async findById(id: string) {
    return this.sources.find((source) => source.id === id) ?? null;
  }
  async listByTenant(tenantId: string) {
    return this.sources.filter((source) => source.tenantId === tenantId);
  }
}

class InMemoryImportedRowRepository implements ImportedRowRepository {
  constructor(
    readonly rows: ImportedRowRecord[],
    readonly importId: string | null = "import-1",
  ) {}
  async saveImport() {}
  async latestImportId() {
    return this.importId;
  }
  async previousImportId() {
    return null;
  }
  async rowsOfImport() {
    return this.rows;
  }
  async rowCountOfImport() {
    return this.rows.length;
  }
}

class InMemorySqlExecutor implements SqlExecutorPort {
  readonly guardedSql: string[] = [];
  constructor(readonly resultRows: Record<string, string | number | null>[]) {}
  async execute(input: {
    tenantId: string;
    importId: string;
    guardedSql: string;
  }) {
    this.guardedSql.push(input.guardedSql);
    return this.resultRows;
  }
}

class SequencedModel implements ModelPort {
  calls = 0;
  constructor(readonly responses: ModelResponse[]) {}
  async converse(_input: {
    systemPrompt: string;
    messages: ModelMessage[];
    tools: ModelTool[];
  }) {
    const response = this.responses[this.calls];
    this.calls += 1;
    if (!response) throw new Error("unexpected model call");
    return response;
  }
}

const dataSource = (): DataSourceRecord => ({
  id: "source-1",
  tenantId: "tenant-1",
  name: "Stores",
  sourceUrl: "https://example.com",
  stopped: false,
});
const importedRow = (id: string, store: string | null): ImportedRowRecord => ({
  id,
  rowKey: id,
  dataSourceId: "source-1",
  fields: { store },
});
const turn = (toolCalls: ModelTurn["toolCalls"], text = ""): ModelTurn => ({
  stopReason: "tool_use",
  toolCalls,
  text,
  usage: { inputTokens: 10, cacheReadTokens: 2, outputTokens: 5 },
});
const usageCost = usdMicrosForUsage({
  inputTokens: 10,
  cacheReadTokens: 2,
  outputTokens: 5,
});
const deps = (
  model: ModelPort,
  resultRows: Record<string, string | number | null>[] = [{ store: "Tokyo" }],
) => {
  const questions = new InMemoryQuestionRepository();
  return {
    questions,
    answers: questions,
    spotRequests: new InMemorySpotSupportRequestRepository(),
    aiUsage: new InMemoryAiUsageRepository(),
    model,
    sqlExecutor: new InMemorySqlExecutor(resultRows),
    imports: new InMemoryImportedRowRepository([importedRow("row-1", "Tokyo")]),
    dataSources: new InMemoryDataSourceRepository([dataSource()]),
    audit: new InMemoryAuditLogRepository(),
  };
};
const input = {
  tenantId: "tenant-1",
  userId: "user-1",
  questionId: "question-1",
  questionText: "List stores",
  nowIso: "2026-01-01T00:00:00.000Z",
  monthIso: "2026-01-01",
  monthlyCapUsdMicros: 1_000_000,
};
const answerModel = () =>
  new SequencedModel([
    turn([
      {
        id: "select-1",
        name: "run_select",
        input: { sql: "SELECT store_name AS store FROM imported_rows" },
      },
    ]),
    turn([
      {
        id: "answer-1",
        name: "submit_answer",
        input: { columns: ["store"], definitions: ["store: store_name"] },
      },
    ]),
  ]);

describe("askQuestion", () => {
  it("rejects at the monthly cap and when the tenant has no imported data, without calling the model", async () => {
    const cappedModel = answerModel();
    const capped = deps(cappedModel);
    (capped.aiUsage as InMemoryAiUsageRepository).spent = 1_000_000;
    const cappedResult = await askQuestion(capped, input);
    expect(cappedResult).toEqual({ ok: false, reason: "cost_cap_reached" });
    expect(cappedModel.calls).toBe(0);
    const emptyModel = answerModel();
    const empty = deps(emptyModel);
    empty.dataSources = new InMemoryDataSourceRepository([]);
    const emptyResult = await askQuestion(empty, input);
    expect(emptyResult).toEqual({ ok: false, reason: "no_data_source" });
    expect(emptyModel.calls).toBe(0);

    const noImportModel = answerModel();
    const noImport = deps(noImportModel);
    noImport.imports = new InMemoryImportedRowRepository([], null);
    const noImportResult = await askQuestion(noImport, input);
    expect(noImportResult).toEqual({ ok: false, reason: "no_data_source" });
    expect(noImportModel.calls).toBe(0);
  });

  it("executes a guarded select, saves the answer, usage, and audit entry", async () => {
    const model = new SequencedModel([
      turn([
        {
          id: "select-1",
          name: "run_select",
          input: { sql: "SELECT store_name AS store FROM imported_rows" },
        },
      ]),
      turn([
        {
          id: "answer-1",
          name: "submit_answer",
          input: { columns: ["store"], definitions: ["store: store_name"] },
        },
      ]),
    ]);
    const questionDeps = deps(model, [{ store: "Tokyo" }, { store: "Osaka" }]);
    const result = await askQuestion(questionDeps, input);
    expect(result.ok).toBe(true);
    if (!result.ok || result.status !== "answered") return;
    expect(result.answer.rows).toEqual([
      { store: "Tokyo" },
      { store: "Osaka" },
    ]);
    expect(result.answer.sqlText).toBe(
      "SELECT store_name AS store FROM imported_rows",
    );
    expect(result.answer.costUsdMicros).toBe(usageCost * 2);
    expect(
      (questionDeps.aiUsage as InMemoryAiUsageRepository).records[0]
        ?.costUsdMicros,
    ).toBe(usageCost * 2);
    expect((questionDeps.audit as InMemoryAuditLogRepository).entries).toEqual([
      expect.objectContaining({
        action: "question.answer",
        tenantId: "tenant-1",
        userId: "user-1",
      }),
    ]);
  });

  it("turns a rejected query followed by ask_spot_support into an open support request", async () => {
    const model = new SequencedModel([
      turn([
        {
          id: "bad",
          name: "run_select",
          input: { sql: "DELETE FROM imported_rows" },
        },
      ]),
      turn([
        {
          id: "support",
          name: "ask_spot_support",
          input: { reason: "The query is not allowed" },
        },
      ]),
    ]);
    const questionDeps = deps(model);
    const result = await askQuestion(questionDeps, input);
    expect(result).toMatchObject({
      ok: true,
      status: "spot_support",
      spotRequest: { status: "open", reason: "The query is not allowed" },
    });
    expect(questionDeps.spotRequests.requests).toEqual([
      expect.objectContaining({
        status: "open",
        reason: "The query is not allowed",
      }),
    ]);
  });

  it("creates spot support when the result column exceeds the blank-ratio threshold", async () => {
    const model = new SequencedModel([
      turn([
        {
          id: "select-1",
          name: "run_select",
          input: { sql: "SELECT result FROM imported_rows" },
        },
      ]),
      turn([
        {
          id: "answer-1",
          name: "submit_answer",
          input: { columns: ["result"], definitions: ["result: result"] },
        },
      ]),
    ]);
    const questionDeps = deps(model, [
      { result: null },
      { result: "ok" },
      { result: null },
      { result: null },
    ]);
    const result = await askQuestion(questionDeps, {
      ...input,
      aiBlankThreshold: 0.2,
    });
    expect(result).toMatchObject({
      ok: true,
      status: "spot_support",
      spotRequest: { status: "open" },
    });
    if (result.ok && result.status === "spot_support")
      expect(result.spotRequest.reason).toContain("blank_ratio_over_threshold");
  });

  it("returns turn_limit_exceeded after eight repeated select turns", async () => {
    const repeatedTurns = Array.from({ length: 8 }, (_, index) =>
      turn([
        {
          id: `select-${index}`,
          name: "run_select",
          input: { sql: "SELECT store FROM imported_rows" },
        },
      ]),
    );
    const model = new SequencedModel(repeatedTurns);
    const result = await askQuestion(deps(model), input);
    expect(result).toEqual({ ok: false, reason: "turn_limit_exceeded" });
    expect(model.calls).toBe(8);
  });

  it("rejects results over the ten-thousand-row limit", async () => {
    const model = answerModel();
    const result = await askQuestion(
      deps(
        model,
        Array.from({ length: 10001 }, () => ({ store: "Store" })),
      ),
      input,
    );
    expect(result).toEqual({ ok: false, reason: "row_limit_exceeded" });
  });
});
