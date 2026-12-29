import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { PasswordHasher } from "../../domain/password/passwordHash";
import { testPasswordHasher } from "../../domain/password/passwordHash.testSupport";
import { D1AccountInvitationRepository } from "./D1AccountInvitationRepository";

const accountInvitationsDdl = `
  CREATE TABLE account_invitations (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT
  )
`;

type SqliteDatabase = {
  prepare: (sql: string) => {
    all: <T>() => { results: T[] };
    bind: (...values: unknown[]) => {
      first: <T>() => T | null;
      all: <T>() => { results: T[] };
      run: () => unknown;
    };
  };
};

const createDatabase = () => {
  const database = new DatabaseSync(":memory:");
  database.exec(accountInvitationsDdl);
  let rowsRead = 0;
  const wrappedDatabase: SqliteDatabase = {
    prepare(sql) {
      const statement = database.prepare(sql);
      return {
        all<T>() {
          const results = statement.all() as T[];
          rowsRead += results.length;
          return { results };
        },
        bind(...values) {
          return {
            first<T>() {
              const row = statement.get(...values) as T | undefined;
              if (row) rowsRead += 1;
              return row ?? null;
            },
            all<T>() {
              const results = statement.all(...values) as T[];
              rowsRead += results.length;
              return { results };
            },
            run() {
              return statement.run(...values);
            },
          };
        },
      };
    },
  };
  return {
    database: wrappedDatabase,
    insert: (values: {
      id: string;
      tenantId: string;
      userId: string;
      tokenHash: string;
      expiresAt: string;
      usedAt: string | null;
    }) => {
      database
        .prepare(
          "INSERT INTO account_invitations (id,tenant_id,user_id,token_hash,expires_at,used_at) VALUES (?,?,?,?,?,?)",
        )
        .run(
          values.id,
          values.tenantId,
          values.userId,
          values.tokenHash,
          values.expiresAt,
          values.usedAt,
        );
    },
    rowsRead: () => rowsRead,
  };
};

const sha256TokenHash = (token: string) =>
  `sha256:${createHash("sha256").update(token).digest("hex")}`;

const invitation = (
  id: string,
  tokenHash: string,
  usedAt: string | null = null,
) => ({
  id,
  tenantId: "tenant-1",
  userId: `user-${id}`,
  tokenHash,
  expiresAt: "2999-01-01T00:00:00.000Z",
  usedAt,
});

const spyHasher = () => {
  let verifyCalls = 0;
  const passwordHasher: Pick<PasswordHasher, "verifyPassword"> = {
    verifyPassword: async (...args) => {
      verifyCalls += 1;
      return testPasswordHasher.verifyPassword(...args);
    },
  };
  return { passwordHasher, verifyCalls: () => verifyCalls };
};

describe("D1AccountInvitationRepository.findByTokenHash", () => {
  it.each([
    {
      format: "new",
      token: "new-raw-token",
      storedHash: sha256TokenHash("new-raw-token"),
    },
    {
      format: "old",
      token: "old-raw-token",
      storedHash: "pbkdf2$1000$invalid$invalid",
    },
  ])(
    "does not accept a stored $format token value",
    async ({ token, storedHash, format }) => {
      const database = createDatabase();
      const oldHash =
        format === "old"
          ? await testPasswordHasher.hashPassword(token)
          : storedHash;
      const record = invitation(`inv-${format}`, oldHash);
      database.insert(record);
      const repository = new D1AccountInvitationRepository(
        database.database as never,
        testPasswordHasher,
      );

      expect(await repository.findByTokenHash(oldHash)).toBeNull();
      expect(await repository.findByTokenHash(token)).toEqual(record);
    },
  );

  it("reads one row and does not verify PBKDF2 hashes for a new-format token", async () => {
    const database = createDatabase();
    const targetToken = "target-raw-token";
    for (let index = 0; index < 50; index += 1) {
      const token = `unused-${index}`;
      database.insert(invitation(`inv-${index}`, sha256TokenHash(token)));
    }
    const target = invitation("target", sha256TokenHash(targetToken));
    database.insert(target);
    const spy = spyHasher();
    const repository = new D1AccountInvitationRepository(
      database.database as never,
      spy.passwordHasher,
    );

    expect(await repository.findByTokenHash(targetToken)).toEqual(target);
    expect(spy.verifyCalls()).toBe(0);
    expect(database.rowsRead()).toBe(1);
  });

  it("does not verify PBKDF2 hashes when a new-format token misses", async () => {
    const database = createDatabase();
    for (let index = 0; index < 3; index += 1)
      database.insert(
        invitation(`inv-${index}`, sha256TokenHash(`token-${index}`)),
      );
    const spy = spyHasher();
    const repository = new D1AccountInvitationRepository(
      database.database as never,
      spy.passwordHasher,
    );

    expect(await repository.findByTokenHash("unknown-token")).toBeNull();
    expect(spy.verifyCalls()).toBe(0);
  });

  it.each([
    { name: "unused", usedAt: null, expected: true },
    { name: "used", usedAt: "2026-01-01T00:00:00.000Z", expected: false },
  ])(
    "matches an old-format invitation only when it is $name",
    async ({ usedAt, expected }) => {
      const database = createDatabase();
      const token = "old-format-token";
      const tokenHash = await testPasswordHasher.hashPassword(token);
      const record = invitation("old-format", tokenHash, usedAt);
      database.insert(record);
      const repository = new D1AccountInvitationRepository(
        database.database as never,
        testPasswordHasher,
      );

      expect(await repository.findByTokenHash(token)).toEqual(
        expected ? record : null,
      );
    },
  );

  it("does not verify or match an expired old-format invitation", async () => {
    const database = createDatabase();
    const token = "expired-old-token";
    const tokenHash = await testPasswordHasher.hashPassword(token);
    database.insert({
      ...invitation("expired-old", tokenHash),
      expiresAt: "2000-01-01T00:00:00.000Z",
    });
    const spy = spyHasher();
    const repository = new D1AccountInvitationRepository(
      database.database as never,
      spy.passwordHasher,
    );

    expect(await repository.findByTokenHash(token)).toBeNull();
    expect(spy.verifyCalls()).toBe(0);
  });
});
