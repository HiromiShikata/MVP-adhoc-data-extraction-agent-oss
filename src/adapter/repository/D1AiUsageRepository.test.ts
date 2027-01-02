import { DatabaseSync } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types";
import { describe, expect, it } from "vitest";
import { D1AiUsageRepository } from "./D1AiUsageRepository";

const createD1Database = (): D1Database => {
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

const insertUsage = async (
  database: D1Database,
  id: string,
  tenantId: string,
  questionId: string,
  costUsdMicros: number,
  recordedAt: string,
) => {
  await database
    .prepare(
      "INSERT INTO ai_usage (id, tenant_id, question_id, cost_usd_micros, recorded_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(id, tenantId, questionId, costUsdMicros, recordedAt)
    .run();
};

describe("D1AiUsageRepository", () => {
  it.each([
    { name: "empty month", existing: 0, amount: 100, cap: 100, expected: true },
    {
      name: "at the cap boundary",
      existing: 60,
      amount: 40,
      cap: 100,
      expected: true,
    },
    {
      name: "over the cap",
      existing: 60,
      amount: 41,
      cap: 100,
      expected: false,
    },
  ])(
    "reserves only when the monthly total stays within the cap for $name",
    async ({ existing, amount, cap, expected }) => {
      const database = createD1Database();
      if (existing > 0)
        await insertUsage(
          database,
          "existing",
          "tenant-1",
          "question-existing",
          existing,
          "2026-01-15T00:00:00.000Z",
        );
      const repository = new D1AiUsageRepository(database);
      await expect(
        repository.reserve({
          tenantId: "tenant-1",
          questionId: "question-new",
          monthIso: "2026-01-01",
          amountUsdMicros: amount,
          capUsdMicros: cap,
          recordedAt: "2026-01-20T00:00:00.000Z",
        }),
      ).resolves.toBe(expected);
      await expect(
        repository.spentUsdMicrosThisMonth("tenant-1", "2026-01-01"),
      ).resolves.toBe(expected ? existing + amount : existing);
    },
  );

  it("allows only one concurrent reservation to fill the remaining cap", async () => {
    const repository = new D1AiUsageRepository(createD1Database());
    const reservations = await Promise.all([
      repository.reserve({
        tenantId: "tenant-1",
        questionId: "question-1",
        monthIso: "2026-01-01",
        amountUsdMicros: 100,
        capUsdMicros: 100,
        recordedAt: "2026-01-20T00:00:00.000Z",
      }),
      repository.reserve({
        tenantId: "tenant-1",
        questionId: "question-2",
        monthIso: "2026-01-01",
        amountUsdMicros: 100,
        capUsdMicros: 100,
        recordedAt: "2026-01-20T00:00:00.000Z",
      }),
    ]);

    expect(reservations.sort()).toEqual([false, true]);
  });

  it("counts only rows recorded in the current UTC month", async () => {
    const database = createD1Database();
    await insertUsage(
      database,
      "in-month",
      "tenant-1",
      "question-in-month",
      125,
      "2026-01-31T23:59:59.000Z",
    );
    await insertUsage(
      database,
      "previous-month",
      "tenant-1",
      "question-previous-month",
      500,
      "2025-12-31T23:59:59.000Z",
    );
    const repository = new D1AiUsageRepository(database);

    await expect(
      repository.spentUsdMicrosThisMonth("tenant-1", "2026-01-01"),
    ).resolves.toBe(125);
  });

  it("settles only the question reservation to the settled amount", async () => {
    const database = createD1Database();
    await insertUsage(
      database,
      "target",
      "tenant-1",
      "question-target",
      100,
      "2026-01-15T00:00:00.000Z",
    );
    await insertUsage(
      database,
      "other",
      "tenant-1",
      "question-other",
      200,
      "2026-01-15T00:00:00.000Z",
    );
    const repository = new D1AiUsageRepository(database);

    await repository.settle({
      tenantId: "tenant-1",
      questionId: "question-target",
      monthIso: "2026-01-01",
      costUsdMicros: 37,
    });

    await expect(
      repository.spentUsdMicrosThisMonth("tenant-1", "2026-01-01"),
    ).resolves.toBe(237);
    await expect(
      repository.spentUsdMicrosThisMonth("tenant-1", "2026-02-01"),
    ).resolves.toBe(0);
    await expect(
      database
        .prepare(
          "SELECT cost_usd_micros AS cost FROM ai_usage WHERE question_id=?",
        )
        .bind("question-other")
        .first<{ cost: number }>(),
    ).resolves.toEqual({ cost: 200 });
  });

  it("records the given total for a question", async () => {
    const database = createD1Database();
    const repository = new D1AiUsageRepository(database);

    await repository.record(
      "tenant-1",
      "question-1",
      321,
      "2026-01-15T00:00:00.000Z",
    );

    await expect(
      database
        .prepare(
          "SELECT tenant_id AS tenant, question_id AS question, cost_usd_micros AS cost, recorded_at AS recorded FROM ai_usage",
        )
        .bind()
        .first<{
          tenant: string;
          question: string;
          cost: number;
          recorded: string;
        }>(),
    ).resolves.toEqual({
      tenant: "tenant-1",
      question: "question-1",
      cost: 321,
      recorded: "2026-01-15T00:00:00.000Z",
    });
  });
});
