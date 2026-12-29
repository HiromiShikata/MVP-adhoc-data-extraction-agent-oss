import { describe, expect, it } from "vitest";
import { rfc6238TestSecretBase32 } from "../totp/rfc6238TestSecret.testSupport";
import type {
  TwoFactorLockoutRecord,
  TwoFactorRepository,
  UserTotpSecretRecord,
} from "./adapter-interface/repository/TwoFactorRepository";
import type { SecretCipher } from "./adapter-interface/SecretCipher";
import { verifyTwoFactorLogin } from "./TwoFactorLoginVerify";

class MemoryCipher implements SecretCipher {
  async encrypt(value: string) {
    return `encrypted:${value}`;
  }
  async decrypt(value: string) {
    return value.replace("encrypted:", "");
  }
}
class MemoryTwoFactorRepository implements TwoFactorRepository {
  lockouts = new Map<string, TwoFactorLockoutRecord>();
  async findLockout(userId: string) {
    return this.lockouts.get(userId) ?? null;
  }
  lockCounts = new Map<string, number>();
  async reserveTwoFactorAttempt(input: TwoFactorAttemptReservationInput) {
    const current = this.lockouts.get(input.userId);
    if (current?.lockedUntil && current.lockedUntil > input.nowIso) return null;
    const failedAttempts = (current?.failedAttempts ?? 0) + 1;
    const lockCount = this.lockCounts.get(input.userId) ?? 0;
    const locks = failedAttempts >= input.maxAttempts;
    this.lockCounts.set(input.userId, locks ? lockCount + 1 : lockCount);
    this.lockouts.set(input.userId, {
      userId: input.userId,
      failedAttempts,
      lockedUntil: locks
        ? (input.lockedUntilCandidates[
            Math.min(lockCount, input.lockedUntilCandidates.length - 1)
          ] ?? null)
        : (current?.lockedUntil ?? null),
    });
    return failedAttempts;
  }
  async clearLockout(userId: string) {
    this.lockCounts.set(userId, 0);
    this.lockouts.set(userId, { userId, failedAttempts: 0, lockedUntil: null });
  }
  secret: UserTotpSecretRecord | null = null;
  recovery = new Set<string>();
  async findSecretByUserId() {
    return this.secret;
  }
  async saveSecret(record: UserTotpSecretRecord) {
    this.secret = record;
  }
  async deleteSecret() {
    this.secret = null;
  }
  async replaceRecoveryCodes(_userId: string, codeHashes: string[]) {
    this.recovery = new Set(codeHashes);
  }
  async consumeRecoveryCode(_userId: string, codeHash: string) {
    if (!this.recovery.has(codeHash)) return false;
    this.recovery.delete(codeHash);
    return true;
  }
  async saveChallenge() {}
  async findChallengeByTokenHash() {
    return null;
  }
  async updateChallenge() {}
  async deleteChallenge() {}
}

const enabledSecret = (): UserTotpSecretRecord => ({
  userId: "user-1",
  encryptedSecret: `encrypted:${rfc6238TestSecretBase32}`,
  enabledAt: "2026-01-01T00:00:00.000Z",
  lastUsedStep: null,
});

describe("two-factor login verification", () => {
  it("accepts a new TOTP step and rejects its replay", async () => {
    const twoFactor = new MemoryTwoFactorRepository();
    twoFactor.secret = enabledSecret();
    const cipher = new MemoryCipher();
    await expect(
      verifyTwoFactorLogin(
        { twoFactor, cipher },
        {
          userId: "user-1",
          code: "287082",
          nowUnixSeconds: 59,
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      ),
    ).resolves.toEqual({ ok: true, method: "totp" });
    await expect(
      verifyTwoFactorLogin(
        { twoFactor, cipher },
        {
          userId: "user-1",
          code: "287082",
          nowUnixSeconds: 59,
          nowIso: "2026-01-01T00:00:01.000Z",
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "invalid_code" });
  });

  it("reports no enrollment and wrong codes", async () => {
    const twoFactor = new MemoryTwoFactorRepository();
    const cipher = new MemoryCipher();
    await expect(
      verifyTwoFactorLogin(
        { twoFactor, cipher },
        {
          userId: "user-1",
          code: "287082",
          nowUnixSeconds: 59,
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "not_enabled" });
    twoFactor.secret = enabledSecret();
    await expect(
      verifyTwoFactorLogin(
        { twoFactor, cipher },
        {
          userId: "user-1",
          code: "000000",
          nowUnixSeconds: 59,
          nowIso: "2026-01-01T00:00:00.000Z",
        },
      ),
    ).resolves.toEqual({ ok: false, reason: "invalid_code" });
  });
});
