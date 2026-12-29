import { DatabaseSync } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types";
import { describe, expect, it } from "vitest";
import { D1PasswordResetTokenRepository } from "./D1PasswordResetTokenRepository";
import { D1SessionRepository } from "./D1SessionRepository";

const database = (): D1Database => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE password_reset_tokens (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, requested_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT); CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL)",
  );
  return {
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          const statement = db.prepare(sql);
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

describe("D1PasswordResetTokenRepository", () => {
  it("AC-9: integrates save, lookup, latest request, unused invalidation, and atomic markUsed", async () => {
    const repository = new D1PasswordResetTokenRepository(database());
    await repository.save({
      id: "one",
      userId: "user-1",
      tokenHash: "hash-1",
      requestedAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2026-01-01T01:00:00.000Z",
      usedAt: null,
    });
    await repository.save({
      id: "two",
      userId: "user-1",
      tokenHash: "hash-2",
      requestedAt: "2026-01-01T00:01:00.000Z",
      expiresAt: "2026-01-01T01:01:00.000Z",
      usedAt: null,
    });
    await repository.save({
      id: "other",
      userId: "user-2",
      tokenHash: "hash-3",
      requestedAt: "2026-01-01T00:02:00.000Z",
      expiresAt: "2026-01-01T01:02:00.000Z",
      usedAt: null,
    });
    await expect(repository.findByTokenHash("hash-1")).resolves.toMatchObject({
      id: "one",
      userId: "user-1",
    });
    await expect(repository.latestRequestedAtForUser("user-1")).resolves.toBe(
      "2026-01-01T00:01:00.000Z",
    );
    await repository.invalidateUnusedForUser(
      "user-1",
      "2026-01-01T00:03:00.000Z",
    );
    await expect(repository.findByTokenHash("hash-1")).resolves.toMatchObject({
      usedAt: "2026-01-01T00:03:00.000Z",
    });
    await expect(repository.findByTokenHash("hash-2")).resolves.toMatchObject({
      usedAt: "2026-01-01T00:03:00.000Z",
    });
    await expect(repository.findByTokenHash("hash-3")).resolves.toMatchObject({
      usedAt: null,
    });
    expect(await repository.markUsed("other", "2026-01-01T00:04:00.000Z")).toBe(
      true,
    );
    expect(await repository.markUsed("other", "2026-01-01T00:05:00.000Z")).toBe(
      false,
    );
  });

  it("AC-9: revokes only sessions belonging to the requested user", async () => {
    const db = database();
    await db
      .prepare(
        "INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)",
      )
      .bind("session-1", "user-1", "2099-01-01T00:00:00.000Z")
      .run();
    await db
      .prepare(
        "INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)",
      )
      .bind("session-2", "user-2", "2099-01-01T00:00:00.000Z")
      .run();
    await new D1SessionRepository(db).revokeAllForUser("user-1");
    await expect(
      db
        .prepare("SELECT token_hash FROM sessions WHERE user_id=?")
        .bind("user-1")
        .all(),
    ).resolves.toMatchObject({ results: [] });
    await expect(
      db
        .prepare("SELECT token_hash FROM sessions WHERE user_id=?")
        .bind("user-2")
        .all(),
    ).resolves.toMatchObject({ results: [{ token_hash: "session-2" }] });
  });
});
