import { checkResult } from "../answer/resultCheck";
import {
  canStartQuestion,
  MAX_OUTPUT_TOKENS_PER_MODEL_CALL,
  maxUsdMicrosOfModelCall,
  usdMicrosForUsage,
} from "../cost/aiCost";
import type { EmailSender } from "../mail/EmailSender";
import { notifyOperatorImmediately } from "../operatorNotice/notifyOperator";
import { guardSelectSql } from "../sql/sqlGuard";
import type {
  ModelMessage,
  ModelPort,
  ModelTool,
} from "./adapter-interface/model/ModelPort";
import type { AiCapNoticeRepository } from "./adapter-interface/repository/AiCapNoticeRepository";
import type { AiUsageRepository } from "./adapter-interface/repository/AiUsageRepository";
import type { AuditLogRepository } from "./adapter-interface/repository/AuditLogRepository";
import type { DataSourceRepository } from "./adapter-interface/repository/DataSourceRepository";
import type { ImportedRowRepository } from "./adapter-interface/repository/ImportedRowRepository";
import type { QuestionRepository } from "./adapter-interface/repository/QuestionRepository";
import type {
  SpotSupportRequestRecord,
  SpotSupportRequestRepository,
} from "./adapter-interface/repository/SpotSupportRequestRepository";
import type { SqlExecutorPort } from "./adapter-interface/sql/SqlExecutorPort";

type AskInput = {
  tenantId: string;
  userId: string;
  questionId: string;
  questionText: string;
  nowIso: string;
  monthIso: string;
  monthlyCapUsdMicros: number;
  aiBlankThreshold?: number;
  tenantNotifyEmail: string | null;
};

type AnswerOutput = {
  rows: Record<string, string | number | null>[];
  columns: string[];
  definitions: string[];
  sqlText: string;
  costUsdMicros: number;
};

type AskResult =
  | { ok: true; status: "answered"; answer: AnswerOutput }
  | { ok: true; status: "spot_support"; spotRequest: SpotSupportRequestRecord }
  | {
      ok: false;
      reason:
        | "cost_cap_reached"
        | "no_data_source"
        | "turn_limit_exceeded"
        | "row_limit_exceeded";
    };

// Reserve the worst-case cost of each model call before it starts; the final usage settles the reservation.
const fallbackReservations = new WeakMap<object, Map<string, number>>();

const tools: ModelTool[] = [
  {
    name: "run_select",
    description: "Run a read-only query over imported rows",
    inputSchema: {
      type: "object",
      properties: { sql: { type: "string" } },
      required: ["sql"],
      additionalProperties: false,
    },
  },
  {
    name: "submit_answer",
    description: "Submit an answer",
    inputSchema: {
      type: "object",
      properties: {
        columns: { type: "array", items: { type: "string" } },
        definitions: { type: "array", items: { type: "string" } },
      },
      required: ["columns", "definitions"],
      additionalProperties: false,
    },
  },
  {
    name: "ask_spot_support",
    description: "登録されたデータにない内容を日本語で整備依頼する",
    inputSchema: {
      type: "object",
      properties: {
        reason: {
          type: "string",
          description: "整備が必要な理由を日本語で記述する",
        },
      },
      required: ["reason"],
      additionalProperties: false,
    },
  },
];

const textValue = (value: unknown): string =>
  typeof value === "string" ? value : "";
const stringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

export const askQuestion = async (
  dependencies: {
    questions: QuestionRepository;
    answers: QuestionRepository;
    spotRequests: SpotSupportRequestRepository;
    aiUsage: AiUsageRepository;
    aiCapNoticeRepository: AiCapNoticeRepository;
    emailSender: EmailSender;
    listTenantOwnerEmails: (tenantId: string) => Promise<string[]>;
    mailFromAddress: string;
    operatorEmail: string | null;
    model: ModelPort;
    sqlExecutor: SqlExecutorPort;
    imports: ImportedRowRepository;
    dataSources: DataSourceRepository;
    audit: AuditLogRepository;
    terms?: {
      listByTenant(
        tenantId: string,
      ): Promise<{ name: string; definition: string }[]>;
    };
    rules?: {
      listByTenant(tenantId: string): Promise<{ description: string }[]>;
    };
  },
  input: AskInput,
): Promise<AskResult> => {
  const spent = await dependencies.aiUsage.spentUsdMicrosThisMonth(
    input.tenantId,
    input.monthIso,
  );
  const reportCostCapReached = async (): Promise<AskResult> => {
    if (!dependencies.aiCapNoticeRepository)
      return { ok: false, reason: "cost_cap_reached" };
    const reportNoticeFailure = async (detail: string): Promise<void> => {
      try {
        const reportResult = await notifyOperatorImmediately(
          {
            emailSender: dependencies.emailSender,
            operatorEmail: dependencies.operatorEmail,
            mailFrom: dependencies.mailFromAddress,
          },
          {
            category: "paymentNotificationFailure",
            detail,
            occurredAt: input.nowIso,
          },
        );
        if (reportResult.status === "failed")
          console.error(reportResult.reason);
      } catch (notificationError) {
        console.error(notificationError);
      }
    };
    try {
      const claimResult = await dependencies.aiCapNoticeRepository.claim({
        tenantId: input.tenantId,
        monthIso: input.monthIso,
        claimedAt: input.nowIso,
      });
      if (claimResult === "claimed") {
        const releaseClaim = async (): Promise<void> => {
          try {
            await dependencies.aiCapNoticeRepository.release({
              tenantId: input.tenantId,
              monthIso: input.monthIso,
            });
          } catch (releaseError) {
            await reportNoticeFailure(
              `AI cap notice claim release failed for tenant ${input.tenantId} in ${input.monthIso}: ${String(releaseError)}`,
            );
          }
        };
        try {
          const recipients = input.tenantNotifyEmail
            ? [input.tenantNotifyEmail]
            : await dependencies.listTenantOwnerEmails(input.tenantId);
          const failedRecipients: string[] = [];
          for (const recipient of recipients) {
            try {
              const sendResult = await dependencies.emailSender.send({
                from: dependencies.mailFromAddress,
                to: recipient,
                subject: "AI利用上限に達しました",
                textBody: `テナントのAI利用上限に達したため、${input.monthIso}の質問受付を停止しています。`,
              });
              if (sendResult.status === "failed")
                throw new Error(sendResult.reason);
            } catch {
              failedRecipients.push(recipient);
            }
          }
          if (failedRecipients.length > 0) {
            if (failedRecipients.length === recipients.length)
              await releaseClaim();
            await reportNoticeFailure(
              `AI cap notice delivery failed for tenant ${input.tenantId} in ${input.monthIso}; failed recipients: ${failedRecipients.join(", ")}`,
            );
          } else if (recipients.length === 0) await releaseClaim();
        } catch (ownerListError) {
          await releaseClaim();
          console.error(ownerListError);
        }
      }
    } catch (noticeError) {
      console.error(noticeError);
    }
    return { ok: false, reason: "cost_cap_reached" };
  };
  if (
    !canStartQuestion({
      spentUsdMicros: spent,
      capUsdMicros: input.monthlyCapUsdMicros,
    })
  )
    return reportCostCapReached();
  const sources = await dependencies.dataSources.listByTenant(input.tenantId);
  const activeSource = sources.find((source) => !source.stopped);
  if (!activeSource) return { ok: false, reason: "no_data_source" };
  const importId = await dependencies.imports.latestImportId(
    input.tenantId,
    activeSource.id,
  );
  if (importId === null) return { ok: false, reason: "no_data_source" };
  const previousImportId = await dependencies.imports.previousImportId(
    input.tenantId,
    activeSource.id,
  );
  const previousRows = previousImportId
    ? await dependencies.imports.rowsOfImport(input.tenantId, previousImportId)
    : [];
  await dependencies.questions.save({
    id: input.questionId,
    tenantId: input.tenantId,
    userId: input.userId,
    text: input.questionText,
    createdAt: input.nowIso,
  });
  const messages: ModelMessage[] = [
    { role: "user", content: input.questionText },
  ];
  let totalCostUsdMicros = 0;
  let sqlText = "";
  let resultRows: Record<string, string | number | null>[] = [];
  let executedQuery = false;
  let invalidQuery = false;
  let modelWasCalled = false;
  let reservedAmountUsdMicros = 0;
  const reserveModelCall = async (
    amountUsdMicros: number,
  ): Promise<boolean> => {
    if (dependencies.aiUsage.reserve)
      return dependencies.aiUsage.reserve({
        tenantId: input.tenantId,
        questionId: input.questionId,
        monthIso: input.monthIso,
        amountUsdMicros,
        capUsdMicros: input.monthlyCapUsdMicros,
        recordedAt: input.nowIso,
      });
    let reservations = fallbackReservations.get(dependencies.aiUsage);
    if (!reservations) {
      reservations = new Map();
      fallbackReservations.set(dependencies.aiUsage, reservations);
    }
    const key = `${input.tenantId}:${input.monthIso}`;
    const held = reservations.get(key) ?? 0;
    if (spent + held + amountUsdMicros > input.monthlyCapUsdMicros)
      return false;
    reservations.set(key, held + amountUsdMicros);
    reservedAmountUsdMicros += amountUsdMicros;
    return true;
  };
  const createSpotSupport = async (reason: string): Promise<AskResult> => {
    const request: SpotSupportRequestRecord = {
      id: `${input.questionId}-spot-support`,
      tenantId: input.tenantId,
      questionId: input.questionId,
      reason:
        reason || "Requested information is not represented by imported data.",
      status: "open",
      createdAt: input.nowIso,
    };
    await dependencies.spotRequests.save(request);
    return { ok: true, status: "spot_support", spotRequest: request };
  };
  try {
    for (let turnNumber = 0; turnNumber < 8; turnNumber += 1) {
      const systemPrompt = `回答は必ず日本語で書き、登録された用語とルールを適用する。使った定義も必ず日本語で記述する。回答、定義、整備依頼の理由を含むすべての自然言語出力は日本語にする。Answer questions using only the exposed imported_rows table. Its available columns are row_key, store_name, address, street_address, telephone, postal_code, prefecture, city, monthly_fee, source_url, import_id, executed_at, and fields_json. Use only these exact English column names in SQL and in submit_answer.columns; never use Japanese column names. Address is the complete store street address. Every number must come from query results. For numeric ordering of monthly_fee, use CAST(monthly_fee AS INTEGER). If the requested fact is not represented by these available columns, call ask_spot_support with a concise reason instead of inventing a value. Always use exactly one SELECT that returns every row the whole request asks for; for several requested items, use IN or OR in that single query. Do not run one SELECT per item. Always use run_select before submit_answer. After receiving query rows, submit_answer with the exact returned column names. If you run another run_select, its result replaces the previous result and the final answer is based only on the last query, so re-run one combined SELECT containing every requested item before submit_answer. Terms: ${dependencies.terms ? (await dependencies.terms.listByTenant(input.tenantId)).map((term) => `${term.name}=${term.definition}`).join("; ") : ""} Rules: ${dependencies.rules ? (await dependencies.rules.listByTenant(input.tenantId)).map((rule) => rule.description).join("; ") : ""}`;
      const request = {
        systemPrompt,
        messages,
        tools,
        maxOutputTokens: MAX_OUTPUT_TOKENS_PER_MODEL_CALL,
      };
      if (!(await reserveModelCall(maxUsdMicrosOfModelCall(request))))
        return reportCostCapReached();
      modelWasCalled = true;
      const turn = await dependencies.model.converse(request);
      totalCostUsdMicros += usdMicrosForUsage(turn.usage);
      const toolCall = turn.toolCalls[0];
      if (!toolCall) continue;
      if (toolCall.name === "run_select") {
        const guarded = guardSelectSql(textValue(toolCall.input.sql));
        if (!guarded.ok) {
          invalidQuery = true;
          messages.push({
            role: "assistant",
            content: "",
            toolCalls: [
              {
                id: toolCall.id,
                name: toolCall.name,
                arguments: JSON.stringify(toolCall.input),
              },
            ],
          });
          messages.push({
            role: "tool",
            content: JSON.stringify({ id: toolCall.id, error: guarded.reason }),
            toolCallId: toolCall.id,
          });
          continue;
        }
        sqlText = textValue(toolCall.input.sql);
        resultRows = await dependencies.sqlExecutor.execute({
          tenantId: input.tenantId,
          importId,
          guardedSql: guarded.sql,
        });
        executedQuery = true;
        if (resultRows.length > 10000)
          return { ok: false, reason: "row_limit_exceeded" };
        messages.push({
          role: "assistant",
          content: "",
          toolCalls: [
            {
              id: toolCall.id,
              name: toolCall.name,
              arguments: JSON.stringify(toolCall.input),
            },
          ],
        });
        messages.push({
          role: "tool",
          content: JSON.stringify({
            rows: resultRows,
            instruction:
              "The final answer is based only on the result of the last run_select. If more requested items remain, re-run one combined SELECT using IN or OR before submit_answer.",
          }),
          toolCallId: toolCall.id,
        });
        continue;
      }
      if (toolCall.name === "ask_spot_support") {
        return createSpotSupport(textValue(toolCall.input.reason));
      }
      if (toolCall.name === "submit_answer") {
        if (!executedQuery)
          return createSpotSupport(
            "回答に必要なデータ取得が実行されなかったため、確認が必要です。",
          );
        const columns = stringList(toolCall.input.columns);
        const definitions = stringList(toolCall.input.definitions);
        const checkInput =
          input.aiBlankThreshold === undefined
            ? { rows: resultRows, columns, previousRowsByKey: new Map() }
            : {
                rows: resultRows,
                columns,
                previousRowsByKey: new Map(
                  previousRows.map((row) => [row.rowKey, row.fields]),
                ),
                threshold: input.aiBlankThreshold,
              };
        const check = checkResult(checkInput);
        if (!check.ok) {
          const request: SpotSupportRequestRecord = {
            id: `${input.questionId}-spot-support`,
            tenantId: input.tenantId,
            questionId: input.questionId,
            reason: check.issues
              .map((issue) =>
                issue.kind === "blank_ratio_over_threshold"
                  ? `${issue.kind}:${issue.column}`
                  : `${issue.kind}:${issue.rowKey}`,
              )
              .join(","),
            status: "open",
            createdAt: input.nowIso,
          };
          await dependencies.spotRequests.save(request);
          return { ok: true, status: "spot_support", spotRequest: request };
        }
        const answer = {
          rows: resultRows,
          columns,
          definitions,
          sqlText,
          costUsdMicros: totalCostUsdMicros,
        };
        await dependencies.answers.saveAnswer({
          ...answer,
          questionId: input.questionId,
          createdAt: input.nowIso,
        });
        await dependencies.audit.save({
          tenantId: input.tenantId,
          userId: input.userId,
          action: "question.answer",
          detail: input.questionId,
          occurredAt: input.nowIso,
        });
        return { ok: true, status: "answered", answer };
      }
    }
    if (!executedQuery && !invalidQuery)
      return createSpotSupport(
        "回答に必要なデータ取得が実行されなかったため、確認が必要です。",
      );
    return { ok: false, reason: "turn_limit_exceeded" };
  } finally {
    if (dependencies.aiUsage.settle && modelWasCalled)
      await dependencies.aiUsage.settle({
        tenantId: input.tenantId,
        questionId: input.questionId,
        monthIso: input.monthIso,
        costUsdMicros: totalCostUsdMicros,
      });
    if (reservedAmountUsdMicros > 0) {
      const reservations = fallbackReservations.get(dependencies.aiUsage);
      const key = `${input.tenantId}:${input.monthIso}`;
      const held = reservations?.get(key) ?? 0;
      if (held <= reservedAmountUsdMicros) reservations?.delete(key);
      else reservations?.set(key, held - reservedAmountUsdMicros);
    }
    if (modelWasCalled)
      await dependencies.aiUsage.record(
        input.tenantId,
        input.questionId,
        totalCostUsdMicros,
        input.nowIso,
      );
  }
};
