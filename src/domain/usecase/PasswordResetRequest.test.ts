import { describe, expect, it } from "vitest";
import { passwordResetTokenHash } from "../passwordReset/passwordResetTokenHash";
import type {
  PasswordResetTokenRecord,
  PasswordResetTokenRepository,
} from "./adapter-interface/repository/PasswordResetTokenRepository";
import type { TenantIdentityProviderRepository } from "./adapter-interface/repository/TenantIdentityProviderRepository";
import type {
  UserRecord,
  UserRepository,
} from "./adapter-interface/repository/UserRepository";
import { requestPasswordReset } from "./PasswordResetRequest";

class Users implements UserRepository {
  constructor(readonly records: UserRecord[]) {}
  async findByEmail(email: string) {
    return this.records.find((user) => user.email === email) ?? null;
  }
  async findById(id: string) {
    return this.records.find((user) => user.id === id) ?? null;
  }
  async save(user: UserRecord) {
    const i = this.records.findIndex((item) => item.id === user.id);
    if (i >= 0) this.records[i] = user;
  }
  async listByTenantEmailIgnoringCase() {
    return [];
  }
}
class Providers implements TenantIdentityProviderRepository {
  constructor(readonly enforceSso: boolean) {}
  async findByTenantId() {
    return this.enforceSso
      ? {
          tenantId: "tenant-1",
          issuer: "https://issuer.test",
          clientId: "client",
          clientSecretCiphertext: "cipher",
          clientSecretIv: "iv",
          enforceSso: true,
          updatedAt: "now",
        }
      : null;
  }
  async save() {}
}
class Tokens implements PasswordResetTokenRepository {
  constructor(readonly records: PasswordResetTokenRecord[] = []) {}
  async save(record: PasswordResetTokenRecord) {
    this.records.push(record);
  }
  async findByTokenHash(hash: string) {
    return this.records.find((record) => record.tokenHash === hash) ?? null;
  }
  async latestRequestedAtForUser(userId: string) {
    return (
      this.records.findLast((record) => record.userId === userId)
        ?.requestedAt ?? null
    );
  }
  async invalidateUnusedForUser(userId: string, usedAtIso: string) {
    for (const record of this.records)
      if (record.userId === userId && record.usedAt === null)
        record.usedAt = usedAtIso;
  }
  async markUsed(id: string, usedAtIso: string) {
    const record = this.records.find((item) => item.id === id);
    if (!record || record.usedAt !== null) return false;
    record.usedAt = usedAtIso;
    return true;
  }
}
const user = (overrides: Partial<UserRecord> = {}): UserRecord => ({
  id: "user-1",
  tenantId: "tenant-1",
  email: "member@example.test",
  displayName: "Member",
  passwordHash: "hash",
  isSuperAdmin: false,
  suspended: false,
  ...overrides,
});

describe("requestPasswordReset", () => {
  it("AC-1: table-drives issued and each not-issued reason without saving a token", async () => {
    const cases = [
      {
        name: "unknown email",
        records: [],
        email: "missing@example.test",
        providers: false,
        expected: { kind: "not_issued", reason: "unknown_email" },
      },
      {
        name: "suspended user",
        records: [user({ suspended: true })],
        email: user().email,
        providers: false,
        expected: { kind: "not_issued", reason: "suspended" },
      },
      {
        name: "SSO-only user",
        records: [user()],
        email: user().email,
        providers: true,
        expected: { kind: "not_issued", reason: "sso_only" },
      },
      {
        name: "recent request",
        records: [user()],
        email: user().email,
        providers: false,
        expected: { kind: "not_issued", reason: "cooldown" },
        recent: "2026-01-01T00:00:30.000Z",
      },
      {
        name: "registered user",
        records: [user()],
        email: user().email,
        providers: false,
        expected: { kind: "issued" },
      },
    ] as const;
    for (const testCase of cases) {
      const fixtureRecords = testCase.recent
        ? [
            {
              id: "old",
              userId: "user-1",
              tokenHash: "old-hash",
              requestedAt: testCase.recent,
              expiresAt: "2026-01-01T01:00:30.000Z",
              usedAt: null,
            },
          ]
        : [];
      const tokens = new Tokens(fixtureRecords);
      const recordCountBefore = tokens.records.length;
      const usedAtBefore = tokens.records.map((record) => record.usedAt);
      const result = await requestPasswordReset(
        {
          users: new Users([...testCase.records]),
          passwordResetTokens: tokens,
          identityProviders: new Providers(testCase.providers),
          newId: () => "new-id",
          newToken: () => "raw-token",
        },
        { email: testCase.email, nowIso: "2026-01-01T00:01:00.000Z" },
      );
      expect(result.kind, testCase.name).toBe(testCase.expected.kind);
      if (result.kind === "not_issued")
        expect(result.reason).toBe(testCase.expected.reason);
      if (result.kind === "not_issued") {
        expect(tokens.records).toHaveLength(recordCountBefore);
        expect(tokens.records.map((record) => record.usedAt)).toEqual(
          usedAtBefore,
        );
      }
      if (testCase.name === "registered user") {
        expect(result).toMatchObject({
          kind: "issued",
          userId: "user-1",
          rawToken: "raw-token",
          expiresAt: "2026-01-01T01:01:00.000Z",
          tokenId: "new-id",
        });
        expect(tokens.records).toHaveLength(1);
        expect(tokens.records[0]?.tokenHash).not.toBe("raw-token");
        expect(tokens.records[0]?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
        expect(tokens.records[0]?.tokenHash).toBe(
          await passwordResetTokenHash("raw-token"),
        );
      }
    }
  });

  it("AC-2: applies cooldown below 60 seconds and issues at exactly 60000 milliseconds", async () => {
    const tokens = new Tokens();
    const deps = {
      users: new Users([user()]),
      passwordResetTokens: tokens,
      identityProviders: new Providers(false),
      newId: (() => {
        let n = 0;
        return () => `id-${++n}`;
      })(),
      newToken: (() => {
        let n = 0;
        return () => `token-${++n}`;
      })(),
    };
    const first = await requestPasswordReset(deps, {
      email: user().email,
      nowIso: "2026-01-01T00:00:00.000Z",
    });
    await expect(
      requestPasswordReset(deps, {
        email: user().email,
        nowIso: "2026-01-01T00:00:59.999Z",
      }),
    ).resolves.toEqual({ kind: "not_issued", reason: "cooldown" });
    const second = await requestPasswordReset(deps, {
      email: user().email,
      nowIso: "2026-01-01T00:01:00.000Z",
    });
    expect(first).toMatchObject({ kind: "issued", tokenId: "id-1" });
    expect(second).toMatchObject({ kind: "issued", tokenId: "id-2" });
    expect(tokens.records[0]?.usedAt).toBe("2026-01-01T00:01:00.000Z");
  });

  it("AC-3: makes the first token used after a second request is issued", async () => {
    const tokens = new Tokens();
    const deps = {
      users: new Users([user()]),
      passwordResetTokens: tokens,
      identityProviders: new Providers(false),
      newId: (() => {
        let n = 0;
        return () => `id-${++n}`;
      })(),
      newToken: (() => {
        let n = 0;
        return () => `token-${++n}`;
      })(),
    };
    const first = await requestPasswordReset(deps, {
      email: user().email,
      nowIso: "2026-01-01T00:00:00.000Z",
    });
    await requestPasswordReset(deps, {
      email: user().email,
      nowIso: "2026-01-01T00:01:00.000Z",
    });
    expect(first.kind).toBe("issued");
    expect(tokens.records[0]?.usedAt).toBe("2026-01-01T00:01:00.000Z");
  });
});
