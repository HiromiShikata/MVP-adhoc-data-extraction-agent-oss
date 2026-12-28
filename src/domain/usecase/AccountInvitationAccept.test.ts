import { describe, expect, it } from "vitest";
import { testPasswordHasher } from "../password/passwordHash.testSupport";
import { acceptAccountInvitation } from "./AccountInvitationAccept";
import type {
  AccountInvitationRepository,
  InvitationRecord,
} from "./adapter-interface/repository/AccountInvitationRepository";
import type {
  UserRecord,
  UserRepository,
} from "./adapter-interface/repository/UserRepository";

class InMemoryInvitationRepository implements AccountInvitationRepository {
  readonly invitations: InvitationRecord[];
  readonly markedUsed: { id: string; usedAtIso: string }[] = [];
  constructor(invitations: InvitationRecord[]) {
    this.invitations = invitations;
  }
  async save(invitation: InvitationRecord) {
    this.invitations.push(invitation);
  }
  async findByTokenHash(tokenHash: string) {
    return (
      this.invitations.find(
        (invitation) => invitation.tokenHash === tokenHash,
      ) ?? null
    );
  }
  async markUsed(id: string, usedAtIso: string) {
    this.markedUsed.push({ id, usedAtIso });
    const invitation = this.invitations.find((item) => item.id === id);
    if (invitation) invitation.usedAt = usedAtIso;
  }
}

class InMemoryUserRepository implements UserRepository {
  readonly users: UserRecord[];
  readonly savedUsers: UserRecord[] = [];
  constructor(users: UserRecord[]) {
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
    const index = this.users.findIndex((item) => item.id === user.id);
    if (index >= 0) this.users[index] = user;
  }
}

const invitationFixture = (
  overrides: Partial<InvitationRecord> = {},
): InvitationRecord => ({
  id: "inv-1",
  tenantId: "tenant-1",
  userId: "user-1",
  tokenHash: "token-hash",
  expiresAt: "2026-01-02T00:00:00.000Z",
  usedAt: null,
  ...overrides,
});
const userFixture = (): UserRecord => ({
  id: "user-1",
  tenantId: "tenant-1",
  email: "member@example.com",
  displayName: "Member",
  passwordHash: null,
  isSuperAdmin: false,
  suspended: false,
});

describe("acceptAccountInvitation", () => {
  it("returns the right failure for unknown, expired, and used invitations", async () => {
    const cases = [
      { invitation: null, tokenHash: "missing", reason: "not_found" },
      {
        invitation: invitationFixture({
          expiresAt: "2025-12-31T23:59:59.000Z",
        }),
        tokenHash: "token-hash",
        reason: "expired",
      },
      {
        invitation: invitationFixture({ usedAt: "2025-12-31T00:00:00.000Z" }),
        tokenHash: "token-hash",
        reason: "already_used",
      },
    ] as const;
    for (const testCase of cases) {
      const invitations = new InMemoryInvitationRepository(
        testCase.invitation ? [testCase.invitation] : [],
      );
      const result = await acceptAccountInvitation(
        {
          invitations,
          users: new InMemoryUserRepository([userFixture()]),
          passwordHasher: testPasswordHasher,
        },
        {
          tokenHash: testCase.tokenHash,
          password: "new-password",
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      );
      expect(result).toEqual({ ok: false, reason: testCase.reason });
    }
  });

  it("sets the user's password and marks a valid invitation used", async () => {
    const invitations = new InMemoryInvitationRepository([invitationFixture()]);
    const users = new InMemoryUserRepository([userFixture()]);
    const result = await acceptAccountInvitation(
      { invitations, users, passwordHasher: testPasswordHasher },
      {
        tokenHash: "token-hash",
        password: "new-password",
        nowIso: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(result).toEqual({ ok: true, userId: "user-1" });
    expect(users.savedUsers[0]?.passwordHash).not.toBeNull();
    expect(
      await testPasswordHasher.verifyPassword(
        "new-password",
        users.savedUsers[0]?.passwordHash ?? "",
      ),
    ).toBe(true);
    expect(invitations.markedUsed).toEqual([
      { id: "inv-1", usedAtIso: "2026-01-01T00:00:00.000Z" },
    ]);
    const secondResult = await acceptAccountInvitation(
      { invitations, users, passwordHasher: testPasswordHasher },
      {
        tokenHash: "token-hash",
        password: "another",
        nowIso: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(secondResult).toEqual({ ok: false, reason: "already_used" });
  });
});
