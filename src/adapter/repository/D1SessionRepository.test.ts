import { DatabaseSync } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types";
import { describe, expect, it } from "vitest";
import { D1SessionRepository } from "./D1SessionRepository";

const createD1Database = (): D1Database => {
  const database = new DatabaseSync(":memory:");
  database.exec(
    "CREATE TABLE sessions ( token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL )",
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
            async all<T>() {
              return { results: statement.all(...values) as T[] };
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

describe("D1SessionRepository.findUserIdByTokenHash", () => {
  it.each([
    {
      name: "expired row",
      expiresAt: "2025-12-31T23:59:59.000Z",
      expectedUserId: null,
    },
    {
      name: "unexpired row",
      expiresAt: "2099-01-01T00:00:00.000Z",
      expectedUserId: "user-1",
    },
  ])(
    "returns the expected result for a $name",
    async ({ expiresAt, expectedUserId }) => {
      const database = createD1Database();
      const repository = new D1SessionRepository(database);
      await repository.save("token-hash", "user-1", expiresAt);

      await expect(
        repository.findUserIdByTokenHash("token-hash"),
      ).resolves.toBe(expectedUserId);
    },
  );
});
