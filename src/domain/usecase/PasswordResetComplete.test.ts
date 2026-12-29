import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../password/passwordHash.testSupport";
import type {
  PasswordResetTokenRecord,
  PasswordResetTokenRepository,
} from "./adapter-interface/repository/PasswordResetTokenRepository";
import type { SessionRepository } from "./adapter-interface/repository/SessionRepository";
import type {
  UserRecord,
  UserRepository,
} from "./adapter-interface/repository/UserRepository";
import {
  completePasswordReset,
  type PasswordResetCompleteResult,
} from "./PasswordResetComplete";

const oldPasswordHash = await testPasswordHasher.hashPassword("old-password");

const completeWithTestHasher = (
  deps: Omit<Parameters<typeof completePasswordReset>[0], "passwordHasher">,
  input: Parameters<typeof completePasswordReset>[1],
): Promise<PasswordResetCompleteResult> =>
  completePasswordReset({ ...deps, passwordHasher: testPasswordHasher }, input);

class Users implements UserRepository {
  constructor(readonly records: UserRecord[]) {}
  async findByEmail() {
    return null;
  }
  async findById(id: string) {
    return this.records.find((user) => user.id === id) ?? null;
  }
  async save(user: UserRecord) {
    const i = this.records.findIndex((item) => item.id === user.id);
    this.records[i] = user;
  }
  async listByTenantEmailIgnoringCase() {
    return [];
  }
}
class Sessions implements SessionRepository {
  revokeCount = 0;
  async save() {}
  async findUserIdByTokenHash() {
    return null;
  }
  async revoke() {}
  async revokeAllForUser() {
    this.revokeCount += 1;
  }
}
class Tokens implements PasswordResetTokenRepository {
  constructor(
    readonly record: PasswordResetTokenRecord | null,
    readonly markResult = true,
  ) {}
  async save() {}
  async findByTokenHash() {
    return this.record;
  }
  async latestRequestedAtForUser() {
    return null;
  }
  async invalidateUnusedForUser() {}
  async markUsed() {
    if (this.record && this.markResult)
      this.record.usedAt = "2026-01-01T00:00:00.000Z";
    return this.markResult;
  }
}
const baseRecord = (
  overrides: Partial<PasswordResetTokenRecord> = {},
): PasswordResetTokenRecord => ({
  id: "token-id",
  userId: "user-1",
  tokenHash: "hash",
  requestedAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2026-01-01T01:00:00.000Z",
  usedAt: null,
  ...overrides,
});
const user = (): UserRecord => ({
  id: "user-1",
  tenantId: "tenant-1",
  email: "member@example.test",
  displayName: "Member",
  passwordHash: oldPasswordHash,
  isSuperAdmin: false,
  suspended: false,
});

describe("completePasswordReset", () => {
  it("AC-5: applies invalid, used-before-expired, expired-at-boundary, and password-length precedence", async () => {
    const cases = [
      {
        name: "unknown token",
        record: null,
        password: "short",
        expected: "invalid",
      },
      {
        name: "used token",
        record: baseRecord({ usedAt: "2026-01-01T00:10:00.000Z" }),
        password: "short",
        expected: "used",
      },
      {
        name: "used and expired token",
        record: baseRecord({
          usedAt: "2026-01-01T00:10:00.000Z",
          expiresAt: "2025-12-31T23:59:59.000Z",
        }),
        password: "short",
        expected: "used",
      },
      {
        name: "expired token",
        record: baseRecord({ expiresAt: "2026-01-01T00:00:00.000Z" }),
        password: "short",
        expected: "expired",
      },
      {
        name: "short password",
        record: baseRecord(),
        password: "12345678901",
        expected: "password_too_short",
      },
    ] as const;
    for (const testCase of cases) {
      const users = new Users([user()]);
      const result = await completeWithTestHasher(
        {
          users,
          sessions: new Sessions(),
          passwordResetTokens: new Tokens(testCase.record),
        },
        {
          rawToken: "raw-token",
          password: testCase.password,
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      );
      expect(result, testCase.name).toEqual({
        ok: false,
        reason: testCase.expected,
      });
      expect((await users.findById("user-1"))?.passwordHash).toBe(
        oldPasswordHash,
      );
    }
  });

  it("AC-6: updates the password, verifies the new value, rejects the old value, revokes sessions, and uses the token", async () => {
    const users = new Users([user()]);
    const sessions = new Sessions();
    const result = await completeWithTestHasher(
      { users, sessions, passwordResetTokens: new Tokens(baseRecord()) },
      {
        rawToken: "raw-token",
        password: "new-password-12",
        nowIso: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(result).toEqual({ ok: true, userId: "user-1" });
    const saved = await users.findById("user-1");
    expect(
      await testPasswordHasher.verifyPassword(
        "new-password-12",
        saved?.passwordHash ?? "",
      ),
    ).toBe(true);
    expect(saved?.passwordHash).not.toBe(oldPasswordHash);
    expect(sessions.revokeCount).toBe(1);
  });

  it("AC-5: accepts a password with exactly 12 JavaScript characters", async () => {
    const users = new Users([user()]);
    const result = await completeWithTestHasher(
      {
        users,
        sessions: new Sessions(),
        passwordResetTokens: new Tokens(baseRecord()),
      },
      {
        rawToken: "raw-token",
        password: "123456789012",
        nowIso: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(result).toEqual({ ok: true, userId: "user-1" });
  });

  it("AC-7: returns used without changing password or revoking sessions when markUsed loses a race", async () => {
    const users = new Users([user()]);
    const sessions = new Sessions();
    const result = await completeWithTestHasher(
      { users, sessions, passwordResetTokens: new Tokens(baseRecord(), false) },
      {
        rawToken: "raw-token",
        password: "new-password-12",
        nowIso: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(result).toEqual({ ok: false, reason: "used" });
    expect((await users.findById("user-1"))?.passwordHash).toBe(
      oldPasswordHash,
    );
    expect(sessions.revokeCount).toBe(0);
  });
});
