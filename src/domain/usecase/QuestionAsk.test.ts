import { DatabaseSync } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types";
import { describe, expect, it, vi } from "vitest";
import { D1AiUsageRepository } from "../../adapter/repository/D1AiUsageRepository";
import { maxUsdMicrosOfModelCall, usdMicrosForUsage } from "../cost/aiCost";
import type {
  EmailMessage,
  EmailSender,
  EmailSendResult,
} from "../mail/EmailSender";
import { InMemoryEmailSender } from "../mail/InMemoryEmailSender";
import type {
  ModelMessage,
  ModelPort,
  ModelTool,
  ModelTurn,
} from "./adapter-interface/model/ModelPort";
import type { AiCapNoticeRepository } from "./adapter-interface/repository/AiCapNoticeRepository";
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
  async reserve(input: Parameters<AiUsageRepository["reserve"]>[0]) {
    const held = this.records
      .filter(
        (record) =>
          record.tenantId === input.tenantId &&
          record.recordedAt.startsWith(input.monthIso.slice(0, 7)),
      )
      .reduce((total, record) => total + record.costUsdMicros, 0);
    if (this.spent + held + input.amountUsdMicros > input.capUsdMicros)
      return false;
    this.records.push({
      tenantId: input.tenantId,
      questionId: input.questionId,
      costUsdMicros: input.amountUsdMicros,
      recordedAt: input.recordedAt,
    });
    return true;
  }
  async settle(input: Parameters<AiUsageRepository["settle"]>[0]) {
    const matchingIndexes = this.records
      .map((record, index) => ({ record, index }))
      .filter(
        ({ record }) =>
          record.tenantId === input.tenantId &&
          record.questionId === input.questionId &&
          record.recordedAt.startsWith(input.monthIso.slice(0, 7)),
      )
      .map(({ index }) => index);
    const firstIndex = matchingIndexes[0];
    if (firstIndex === undefined) return;
    const firstRecord = this.records[firstIndex];
    if (!firstRecord) return;
    firstRecord.costUsdMicros = input.costUsdMicros;
    for (const index of matchingIndexes.slice(1).reverse())
      this.records.splice(index, 1);
  }
  async spentUsdMicrosThisMonth() {
    return this.spent;
  }
}

class ConcurrentReadAiUsageRepository extends InMemoryAiUsageRepository {
  private readCount = 0;
  private releaseSecondRead: (() => void) | null = null;
  async spentUsdMicrosThisMonth(tenantId: string, monthIso: string) {
    this.readCount += 1;
    if (this.readCount === 1)
      await new Promise<void>((resolve) => {
        this.releaseSecondRead = resolve;
        setTimeout(resolve, 100);
      });
    else if (this.readCount === 2) this.releaseSecondRead?.();
    return this.records
      .filter(
        (record) =>
          record.tenantId === tenantId &&
          record.recordedAt.startsWith(monthIso.slice(0, 7)),
      )
      .reduce((total, record) => total + record.costUsdMicros, 0);
  }
}

class InMemoryAiCapNoticeRepository implements AiCapNoticeRepository {
  readonly claims: { tenantId: string; monthIso: string; claimedAt: string }[] =
    [];
  async claim(input: {
    tenantId: string;
    monthIso: string;
    claimedAt: string;
  }) {
    if (
      this.claims.some(
        (claim) =>
          claim.tenantId === input.tenantId &&
          claim.monthIso === input.monthIso,
      )
    )
      return "already_claimed" as const;
    this.claims.push(input);
    return "claimed" as const;
  }
  async release(input: { tenantId: string; monthIso: string }) {
    const index = this.claims.findIndex(
      (claim) =>
        claim.tenantId === input.tenantId && claim.monthIso === input.monthIso,
    );
    if (index >= 0) this.claims.splice(index, 1);
  }
}

class FailFirstEmailSender implements EmailSender {
  readonly messages: EmailMessage[] = [];
  private failed = false;
  async send(message: EmailMessage): Promise<EmailSendResult> {
    this.messages.push(message);
    if (!this.failed) {
      this.failed = true;
      return { status: "failed", reason: "temporary failure" };
    }
    return { status: "sent", messageId: `in-memory-${this.messages.length}` };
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
  constructor(
    readonly resultRows: Record<string, string | number | null>[],
    readonly failure?: Error,
  ) {}
  async execute(input: {
    tenantId: string;
    importId: string;
    guardedSql: string;
  }) {
    this.guardedSql.push(input.guardedSql);
    if (this.failure) throw this.failure;
    return this.resultRows;
  }
}

class SequencedModel implements ModelPort {
  calls = 0;
  readonly inputs: {
    systemPrompt: string;
    messages: ModelMessage[];
    tools: ModelTool[];
  }[] = [];
  constructor(
    readonly responses: ModelResponse[],
    readonly failureAtCall?: number,
  ) {}
  async converse(_input: {
    systemPrompt: string;
    messages: ModelMessage[];
    tools: ModelTool[];
  }) {
    this.inputs.push(_input);
    if (this.failureAtCall === this.calls) {
      this.calls += 1;
      throw new Error("model failure");
    }
    const response = this.responses[this.calls];
    this.calls += 1;
    if (!response) throw new Error("unexpected model call");
    return response;
  }
}

class ConcurrentModel extends SequencedModel {
  private startedCalls = 0;
  private releaseFirstCall: (() => void) | null = null;
  async converse(input: Parameters<ModelPort["converse"]>[0]) {
    this.startedCalls += 1;
    if (this.startedCalls === 1)
      await new Promise<void>((resolve) => {
        this.releaseFirstCall = resolve;
        setTimeout(resolve, 100);
      });
    else if (this.startedCalls === 2) this.releaseFirstCall?.();
    return super.converse(input);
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
    emailSender: new InMemoryEmailSender(),
    aiCapNoticeRepository: new InMemoryAiCapNoticeRepository(),
    listTenantOwnerEmails: async () => ["owner@example.invalid"],
    mailFromAddress: "noreply@example.invalid",
    operatorEmail: "operator@example.invalid",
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
  tenantNotifyEmail: null,
};

const createD1UsageDatabase = (): D1Database => {
  const database = new DatabaseSync(":memory:");
  database.exec(
    "CREATE TABLE ai_usage ( id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, question_id TEXT, cost_usd_micros INTEGER NOT NULL, recorded_at TEXT NOT NULL )",
  );
  return {
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          const statement = database.prepare(sql);
          return {
            async first<T>() {
              return (statement.get(...values) as T | undefined) ?? null;
            },
            async run() {
              const result = statement.run(...values);
              return {
                success: true,
                meta: {
                  changes: Number(result.changes),
                  last_row_id: Number(result.lastInsertRowid),
                  duration: 0,
                  rows_read: 0,
                  rows_written: Number(result.changes),
                },
              };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
};

const worstCaseCallCost = async () => {
  const model = new SequencedModel([
    turn([
      { id: "support", name: "ask_spot_support", input: { reason: "help" } },
    ]),
  ]);
  const calibration = deps(model);
  await askQuestion(calibration, {
    ...input,
    monthlyCapUsdMicros: 100_000_000,
  });
  const request = model.inputs[0];
  if (!request) throw new Error("calibration did not call the model");
  return maxUsdMicrosOfModelCall(request);
};

const modelTurnAtLeastCost = (
  id: string,
  costUsdMicros: number,
): ModelTurn => ({
  ...turn([{ id, name: "ask_spot_support", input: { reason: "help" } }]),
  usage: {
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: Math.floor(costUsdMicros / 0.75),
  },
});

class InterleavingD1AiUsageRepository extends D1AiUsageRepository {
  private firstSettleReached: (() => void) | null = null;
  private resolveReleaseFirstSettle: (() => void) | null = null;
  private readonly firstSettleReachedPromise: Promise<void>;
  private readonly releaseFirstSettlePromise: Promise<void>;
  private firstSettle = true;

  constructor(database: D1Database) {
    super(database);
    this.firstSettleReachedPromise = new Promise((resolve) => {
      this.firstSettleReached = resolve;
    });
    this.releaseFirstSettlePromise = new Promise((resolve) => {
      this.resolveReleaseFirstSettle = resolve;
    });
  }

  async settle(input: Parameters<D1AiUsageRepository["settle"]>[0]) {
    await super.settle(input);
    if (this.firstSettle) {
      this.firstSettle = false;
      this.firstSettleReached?.();
      await new Promise<void>((resolve) => {
        this.releaseFirstSettlePromise.then(resolve);
      });
    }
  }

  async waitForFirstSettle() {
    await this.firstSettleReachedPromise;
  }

  releaseFirstSettle() {
    this.resolveReleaseFirstSettle?.();
  }
}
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

  it("allows at most one concurrent question when the remaining cap fits one question", async () => {
    const model = new ConcurrentModel([
      turn([
        {
          id: "support-1",
          name: "ask_spot_support",
          input: { reason: "Needs help" },
        },
      ]),
      turn([
        {
          id: "support-2",
          name: "ask_spot_support",
          input: { reason: "Needs help" },
        },
      ]),
    ]);
    const questionDeps = deps(model);
    questionDeps.aiUsage = new ConcurrentReadAiUsageRepository();
    const questionCost = usageCost;
    const concurrentInput = {
      ...input,
      monthlyCapUsdMicros: questionCost,
    };

    await Promise.all([
      askQuestion(questionDeps, concurrentInput),
      askQuestion(questionDeps, {
        ...concurrentInput,
        questionId: "question-2",
      }),
    ]);

    expect(model.calls).toBeLessThanOrEqual(1);
    expect(
      await (
        questionDeps.aiUsage as InMemoryAiUsageRepository
      ).spentUsdMicrosThisMonth(input.tenantId, input.monthIso),
    ).toBeLessThanOrEqual(questionCost);
  });

  it("keeps concurrent questions within the cap when one model call costs more than the minimum charge", async () => {
    const expensiveUsage = {
      inputTokens: 1000,
      cacheReadTokens: 0,
      outputTokens: 0,
    };
    const expensiveSupportTurn = (id: string): ModelTurn => ({
      ...turn([
        { id, name: "ask_spot_support", input: { reason: "Needs help" } },
      ]),
      usage: expensiveUsage,
    });
    const model = new ConcurrentModel([
      expensiveSupportTurn("support-1"),
      expensiveSupportTurn("support-2"),
    ]);
    const questionDeps = deps(model);
    questionDeps.aiUsage = new ConcurrentReadAiUsageRepository();
    const cap = usdMicrosForUsage(expensiveUsage);

    await Promise.all([
      askQuestion(questionDeps, { ...input, monthlyCapUsdMicros: cap }),
      askQuestion(questionDeps, {
        ...input,
        monthlyCapUsdMicros: cap,
        questionId: "question-2",
      }),
    ]);

    expect(model.calls).toBeLessThanOrEqual(1);
    expect(
      await (
        questionDeps.aiUsage as InMemoryAiUsageRepository
      ).spentUsdMicrosThisMonth(input.tenantId, input.monthIso),
    ).toBeLessThanOrEqual(cap);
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

  it("records the total model cost for every model-starting terminal outcome", async () => {
    const cases = [
      {
        name: "answered",
        model: answerModel(),
        expected: { ok: true, status: "answered" },
        expectedCost: usageCost * 2,
      },
      {
        name: "spot support",
        model: new SequencedModel([
          turn([
            {
              id: "support",
              name: "ask_spot_support",
              input: { reason: "Needs help" },
            },
          ]),
        ]),
        expected: { ok: true, status: "spot_support" },
        expectedCost: usageCost,
      },
      {
        name: "row limit exceeded",
        model: answerModel(),
        expected: { ok: false, reason: "row_limit_exceeded" },
        expectedCost: usageCost,
      },
      {
        name: "turn limit exceeded",
        model: new SequencedModel(
          Array.from({ length: 8 }, (_, index) =>
            turn([
              {
                id: `select-${index}`,
                name: "run_select",
                input: { sql: "SELECT store FROM imported_rows" },
              },
            ]),
          ),
        ),
        expected: { ok: false, reason: "turn_limit_exceeded" },
        expectedCost: usageCost * 8,
      },
    ] as const;

    for (const testCase of cases) {
      const questionDeps = deps(
        testCase.model,
        testCase.name === "row limit exceeded"
          ? Array.from({ length: 10001 }, () => ({ store: "Store" }))
          : undefined,
      );
      const result = await askQuestion(questionDeps, input);
      expect(result).toMatchObject(testCase.expected);
      expect(
        (questionDeps.aiUsage as InMemoryAiUsageRepository).records,
      ).toHaveLength(1);
      expect(
        (questionDeps.aiUsage as InMemoryAiUsageRepository).records[0]
          ?.costUsdMicros,
      ).toBe(testCase.expectedCost);
    }
  });

  it("records model cost when the model throws after an earlier call", async () => {
    const model = new SequencedModel(
      [
        turn([
          {
            id: "select-1",
            name: "run_select",
            input: { sql: "SELECT store FROM imported_rows" },
          },
        ]),
      ],
      1,
    );
    const questionDeps = deps(model);
    await expect(askQuestion(questionDeps, input)).rejects.toThrow(
      "model failure",
    );
    expect((questionDeps.aiUsage as InMemoryAiUsageRepository).records).toEqual(
      [expect.objectContaining({ costUsdMicros: usageCost })],
    );
  });

  it("records model cost when SQL execution throws", async () => {
    const model = new SequencedModel([
      turn([
        {
          id: "select-1",
          name: "run_select",
          input: { sql: "SELECT store FROM imported_rows" },
        },
      ]),
    ]);
    const questionDeps = deps(model);
    questionDeps.sqlExecutor = new InMemorySqlExecutor(
      [],
      new Error("SQL failure"),
    );
    await expect(askQuestion(questionDeps, input)).rejects.toThrow(
      "SQL failure",
    );
    expect((questionDeps.aiUsage as InMemoryAiUsageRepository).records).toEqual(
      [expect.objectContaining({ costUsdMicros: usageCost })],
    );
  });

  it("does not record usage when the model is never called", async () => {
    const capped = deps(answerModel());
    (capped.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;
    await expect(askQuestion(capped, input)).resolves.toEqual({
      ok: false,
      reason: "cost_cap_reached",
    });
    expect((capped.aiUsage as InMemoryAiUsageRepository).records).toHaveLength(
      0,
    );

    const noSource = deps(answerModel());
    noSource.dataSources = new InMemoryDataSourceRepository([]);
    await expect(askQuestion(noSource, input)).resolves.toEqual({
      ok: false,
      reason: "no_data_source",
    });
    expect(
      (noSource.aiUsage as InMemoryAiUsageRepository).records,
    ).toHaveLength(0);
  });

  it("sends one cap notice to the tenant notify address per month", async () => {
    const questionDeps = deps(answerModel());
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;
    const emailSender = questionDeps.emailSender as InMemoryEmailSender;
    const cappedInput = {
      ...input,
      tenantNotifyEmail: "notify@example.invalid",
    };
    await expect(askQuestion(questionDeps, cappedInput)).resolves.toEqual({
      ok: false,
      reason: "cost_cap_reached",
    });
    await expect(
      askQuestion(questionDeps, { ...cappedInput, questionId: "question-2" }),
    ).resolves.toEqual({
      ok: false,
      reason: "cost_cap_reached",
    });
    expect(emailSender.sent).toHaveLength(1);
    expect(emailSender.sent[0]?.to).toBe("notify@example.invalid");
  });

  it("sends the cap notice to each tenant owner when notify email is empty", async () => {
    const questionDeps = deps(answerModel());
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;
    const result = await askQuestion(questionDeps, input);
    expect(result).toEqual({ ok: false, reason: "cost_cap_reached" });
    expect(
      (questionDeps.emailSender as InMemoryEmailSender).sent.map(
        (message) => message.to,
      ),
    ).toEqual(["owner@example.invalid"]);
  });

  it("keeps the cost-cap refusal when claiming the notice fails", async () => {
    const questionDeps = deps(answerModel());
    const emailSender = questionDeps.emailSender as InMemoryEmailSender;
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;
    questionDeps.aiCapNoticeRepository = {
      claim: async () => {
        throw new Error("claim failure");
      },
      release: async () => {},
    };

    await expect(askQuestion(questionDeps, input)).resolves.toEqual({
      ok: false,
      reason: "cost_cap_reached",
    });
    expect(emailSender.sent).toHaveLength(0);
  });

  it("releases the claim when listing tenant owners fails", async () => {
    const questionDeps = deps(answerModel());
    const emailSender = questionDeps.emailSender as InMemoryEmailSender;
    const listTenantOwnerEmails = questionDeps.listTenantOwnerEmails;
    let listCalls = 0;
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;
    questionDeps.listTenantOwnerEmails = async (tenantId) => {
      listCalls += 1;
      if (listCalls === 1) throw new Error("owner list failure");
      return listTenantOwnerEmails(tenantId);
    };

    await expect(askQuestion(questionDeps, input)).resolves.toEqual({
      ok: false,
      reason: "cost_cap_reached",
    });
    await expect(
      askQuestion(questionDeps, { ...input, questionId: "question-2" }),
    ).resolves.toEqual({
      ok: false,
      reason: "cost_cap_reached",
    });
    expect(listCalls).toBe(2);
    expect(emailSender.sent).toHaveLength(1);
  });

  it("sends a new cap notice in a different month", async () => {
    const questionDeps = deps(answerModel());
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;
    await askQuestion(questionDeps, input);
    await askQuestion(questionDeps, {
      ...input,
      questionId: "question-2",
      nowIso: "2026-02-01T00:00:00.000Z",
      monthIso: "2026-02-01",
    });
    expect((questionDeps.emailSender as InMemoryEmailSender).sent).toHaveLength(
      2,
    );
  });

  it("keeps cap refusal unchanged and retries after a failed notice while notifying the operator", async () => {
    const questionDeps = deps(answerModel());
    const emailSender = new FailFirstEmailSender();
    questionDeps.emailSender = emailSender;
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;
    const first = await askQuestion(questionDeps, input);
    const second = await askQuestion(questionDeps, {
      ...input,
      questionId: "question-2",
    });
    expect(first).toEqual({ ok: false, reason: "cost_cap_reached" });
    expect(second).toEqual({ ok: false, reason: "cost_cap_reached" });
    expect(emailSender.messages).toHaveLength(3);
    expect(emailSender.messages[0]?.to).toBe("owner@example.invalid");
    expect(emailSender.messages[1]?.to).toBe("operator@example.invalid");
    expect(emailSender.messages[2]?.to).toBe("owner@example.invalid");
  });

  it("returns the cap refusal when the operator notice itself throws", async () => {
    const questionDeps = deps(answerModel());
    const operatorError = new Error("operator notice failure");
    questionDeps.emailSender = {
      async send(message) {
        if (message.to === "operator@example.invalid") throw operatorError;
        return { status: "failed", reason: "owner delivery failure" };
      },
    };
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      await expect(askQuestion(questionDeps, input)).resolves.toEqual({
        ok: false,
        reason: "cost_cap_reached",
      });
      expect(consoleError).toHaveBeenCalledOnce();
      expect(consoleError).toHaveBeenCalledWith(operatorError);
    } finally {
      consoleError.mockRestore();
    }
  });

  it("keeps the notice claim after partial delivery to tenant owners", async () => {
    const questionDeps = deps(answerModel());
    const messages: EmailMessage[] = [];
    let sendCount = 0;
    questionDeps.emailSender = {
      async send(message) {
        messages.push(message);
        sendCount += 1;
        if (sendCount === 2)
          return { status: "failed", reason: "temporary failure" };
        return { status: "sent", messageId: `in-memory-${sendCount}` };
      },
    };
    questionDeps.listTenantOwnerEmails = async () => [
      "owner-1@example.invalid",
      "owner-2@example.invalid",
    ];
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;

    const first = await askQuestion(questionDeps, input);
    const second = await askQuestion(questionDeps, {
      ...input,
      questionId: "question-2",
    });

    expect(first).toEqual({ ok: false, reason: "cost_cap_reached" });
    expect(second).toEqual({ ok: false, reason: "cost_cap_reached" });
    expect(messages.map((message) => message.to)).toEqual([
      "owner-1@example.invalid",
      "owner-2@example.invalid",
      "operator@example.invalid",
    ]);
  });

  it("keeps the cap refusal when releasing a failed notice claim throws", async () => {
    const questionDeps = deps(answerModel());
    const emailSender = new FailFirstEmailSender();
    questionDeps.emailSender = emailSender;
    questionDeps.aiCapNoticeRepository = {
      claim: async () => "claimed",
      release: async () => {
        throw new Error("release failure");
      },
    };
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;

    await expect(askQuestion(questionDeps, input)).resolves.toEqual({
      ok: false,
      reason: "cost_cap_reached",
    });
    expect(emailSender.messages.map((message) => message.to)).toContain(
      "operator@example.invalid",
    );
  });

  it("keeps the cap refusal when both notice and operator delivery fail", async () => {
    const questionDeps = deps(answerModel());
    const messages: EmailMessage[] = [];
    questionDeps.emailSender = {
      async send(message) {
        messages.push(message);
        return { status: "failed", reason: "temporary failure" };
      },
    };
    (questionDeps.aiUsage as InMemoryAiUsageRepository).spent =
      input.monthlyCapUsdMicros;

    await expect(askQuestion(questionDeps, input)).resolves.toEqual({
      ok: false,
      reason: "cost_cap_reached",
    });
    expect(messages.map((message) => message.to)).toEqual([
      "owner@example.invalid",
      "operator@example.invalid",
    ]);
  });

  it("does not send a cap notice for a request that is not refused", async () => {
    const questionDeps = deps(answerModel());
    await askQuestion(questionDeps, input);
    expect((questionDeps.emailSender as InMemoryEmailSender).sent).toHaveLength(
      0,
    );
  });

  it("defines ask_spot_support with Japanese instructions and a Japanese reason description", async () => {
    const model = new SequencedModel([
      turn([
        {
          id: "support",
          name: "ask_spot_support",
          input: { reason: "Needs help" },
        },
      ]),
    ]);
    await askQuestion(deps(model), input);
    const tool = model.inputs[0]?.tools.find(
      ({ name }) => name === "ask_spot_support",
    );
    expect(tool?.description).toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/u);
    expect(tool?.inputSchema).toMatchObject({
      properties: {
        reason: {
          description: expect.stringMatching(/[\u3040-\u30ff\u4e00-\u9fff]/u),
        },
      },
    });
  });

  it("keeps recorded D1 usage within a one-call cap when the next question follows completion", async () => {
    const cap = await worstCaseCallCost();
    const model = new SequencedModel([
      modelTurnAtLeastCost("support-1", cap),
      modelTurnAtLeastCost("support-2", cap),
    ]);
    const questionDeps = deps(model);
    const database = createD1UsageDatabase();
    questionDeps.aiUsage = new D1AiUsageRepository(database);
    const cappedInput = { ...input, monthlyCapUsdMicros: cap };

    await askQuestion(questionDeps, cappedInput);
    const secondResult = await askQuestion(questionDeps, {
      ...cappedInput,
      questionId: "question-2",
    });

    expect(secondResult).toEqual({ ok: false, reason: "cost_cap_reached" });
    expect(model.calls).toBe(1);
    await expect(
      questionDeps.aiUsage.spentUsdMicrosThisMonth(
        input.tenantId,
        input.monthIso,
      ),
    ).resolves.toBeLessThanOrEqual(cap);
  });

  it("keeps concurrent D1 questions within a one-call cap across settlement and recording", async () => {
    const cap = await worstCaseCallCost();
    const model = new SequencedModel([
      modelTurnAtLeastCost("support-1", cap),
      modelTurnAtLeastCost("support-2", cap),
    ]);
    const questionDeps = deps(model);
    const repository = new InterleavingD1AiUsageRepository(
      createD1UsageDatabase(),
    );
    questionDeps.aiUsage = repository;
    const cappedInput = { ...input, monthlyCapUsdMicros: cap };
    const firstQuestion = askQuestion(questionDeps, cappedInput);
    await repository.waitForFirstSettle();
    const secondQuestion = askQuestion(questionDeps, {
      ...cappedInput,
      questionId: "question-2",
    });
    await secondQuestion;
    repository.releaseFirstSettle();
    await firstQuestion;

    expect(model.calls).toBeLessThanOrEqual(1);
    await expect(
      questionDeps.aiUsage.spentUsdMicrosThisMonth(
        input.tenantId,
        input.monthIso,
      ),
    ).resolves.toBeLessThanOrEqual(cap);
  });
});
