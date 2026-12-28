import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../password/passwordHash.testSupport";
import type { SessionRepository } from "./adapter-interface/repository/SessionRepository";
import type {
  UserRecord,
  UserRepository,
} from "./adapter-interface/repository/UserRepository";
import { loginUser } from "./UserLogin";

type SavedSession = { tokenHash: string; userId: string; expiresAt: string };

class InMemoryUserRepository implements UserRepository {
  readonly users: UserRecord[];
  readonly savedUsers: UserRecord[] = [];
  constructor(users: UserRecord[] = []) {
    this.users = users;
  }
  async findByEmail(email: string) {
    return this.users.find((user) => user.email === email) ?? null;
  }
  async findById(id: string) {
    return this.users.find((user) => user.id === id) ?? null;
  }
  async save(user: UserRecord) {
    this.savedUsers.push(user);
  }
}

class InMemorySessionRepository implements SessionRepository {
  readonly savedSessions: SavedSession[] = [];
  async save(tokenHash: string, userId: string, expiresAt: string) {
    this.savedSessions.push({ tokenHash, userId, expiresAt });
  }
  async findUserIdByTokenHash() {
    return null;
  }
}

const userFixture = async (
  overrides: Partial<UserRecord> = {},
): Promise<UserRecord> => ({
  id: "user-1",
  tenantId: "tenant-1",
  email: "member@example.com",
  displayName: "Member",
  passwordHash: await testPasswordHasher.hashPassword("correct-password"),
  isSuperAdmin: false,
  suspended: false,
  ...overrides,
});

describe("loginUser", () => {
  it("returns the expected result for unknown email, wrong password, and suspended user", async () => {
    const activeUser = await userFixture();
    const cases = [
      {
        name: "unknown email",
        users: [],
        email: activeUser.email,
        password: "correct-password",
        reason: "invalid_credentials",
      },
      {
        name: "wrong password",
        users: [activeUser],
        email: activeUser.email,
        password: "wrong-password",
        reason: "invalid_credentials",
      },
      {
        name: "suspended user",
        users: [await userFixture({ suspended: true })],
        email: activeUser.email,
        password: "correct-password",
        reason: "suspended",
      },
    ] as const;
    for (const testCase of cases) {
      const users = new InMemoryUserRepository(testCase.users);
      const result = await loginUser(
        {
          users,
          sessions: new InMemorySessionRepository(),
          passwordHasher: testPasswordHasher,
        },
        {
          email: testCase.email,
          password: testCase.password,
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      );
      expect(result).toEqual({ ok: false, reason: testCase.reason });
    }
  });

  it("creates a bearer token while storing only its hash and a twelve-hour expiry", async () => {
    const users = new InMemoryUserRepository([await userFixture()]);
    const sessions = new InMemorySessionRepository();
    const result = await loginUser(
      { users, sessions, passwordHasher: testPasswordHasher },
      {
        email: "member@example.com",
        password: "correct-password",
        nowIso: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.userId).toBe("user-1");
    expect(result.sessionToken).not.toHaveLength(0);
    expect(sessions.savedSessions).toHaveLength(1);
    expect(sessions.savedSessions[0]?.userId).toBe("user-1");
    expect(sessions.savedSessions[0]?.tokenHash).not.toBe(result.sessionToken);
    expect(sessions.savedSessions[0]?.expiresAt).toBe(
      "2026-01-01T12:00:00.000Z",
    );
  });
});
