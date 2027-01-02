import { describe, expect, it } from "vitest";
import type {
  TwoFactorChallengeRecord,
  TwoFactorLockoutRecord,
  TwoFactorRepository,
} from "./adapter-interface/repository/TwoFactorRepository";
import {
  completeTwoFactorChallenge,
  issueTwoFactorChallenge,
  recordTwoFactorChallengeFailure,
  resolveTwoFactorChallenge,
} from "./TwoFactorLoginChallenge";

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
  records = new Map<string, TwoFactorChallengeRecord>();
  async findSecretByUserId() {
    return null;
  }
  async saveSecret() {}
  async deleteSecret() {}
  async replaceRecoveryCodes() {}
  async consumeRecoveryCode() {
    return false;
  }
  async saveChallenge(record: TwoFactorChallengeRecord) {
    this.records.set(record.tokenHash, record);
  }
  async findChallengeByTokenHash(tokenHash: string) {
    return this.records.get(tokenHash) ?? null;
  }
  async updateChallenge(record: TwoFactorChallengeRecord) {
    this.records.set(record.tokenHash, record);
  }
  async deleteChallenge(tokenHash: string) {
    this.records.delete(tokenHash);
  }
}

describe("two-factor login challenges", () => {
  it("issues a five-minute challenge, resolves it, and completes it", async () => {
    const twoFactor = new MemoryTwoFactorRepository();
    const issued = await issueTwoFactorChallenge(
      { twoFactor },
      { userId: "user-1", mode: "verify", nowIso: "2026-01-01T00:00:00.000Z" },
    );
    expect(issued.expiresAt).toBe("2026-01-01T00:05:00.000Z");
    await expect(
      resolveTwoFactorChallenge(
        { twoFactor },
        { token: issued.token, nowIso: "2026-01-01T00:04:59.999Z" },
      ),
    ).resolves.toEqual({ ok: true, userId: "user-1", mode: "verify" });
    await completeTwoFactorChallenge({ twoFactor }, { token: issued.token });
    await expect(
      resolveTwoFactorChallenge(
        { twoFactor },
        { token: issued.token, nowIso: "2026-01-01T00:01:00.000Z" },
      ),
    ).resolves.toEqual({ ok: false, reason: "invalid_or_expired" });
  });

  it("rejects invalid and expired tokens and deletes after five failures", async () => {
    const twoFactor = new MemoryTwoFactorRepository();
    await expect(
      resolveTwoFactorChallenge(
        { twoFactor },
        { token: "missing", nowIso: "2026-01-01T00:00:00.000Z" },
      ),
    ).resolves.toEqual({ ok: false, reason: "invalid_or_expired" });
    const issued = await issueTwoFactorChallenge(
      { twoFactor },
      { userId: "user-1", mode: "enroll", nowIso: "2026-01-01T00:00:00.000Z" },
    );
    await expect(
      resolveTwoFactorChallenge(
        { twoFactor },
        { token: issued.token, nowIso: "2026-01-01T00:05:00.000Z" },
      ),
    ).resolves.toEqual({ ok: false, reason: "invalid_or_expired" });
    const retry = await issueTwoFactorChallenge(
      { twoFactor },
      { userId: "user-1", mode: "verify", nowIso: "2026-01-01T00:00:00.000Z" },
    );
    for (let attempt = 0; attempt < 5; attempt += 1)
      await recordTwoFactorChallengeFailure(
        { twoFactor },
        { token: retry.token },
      );
    await expect(
      resolveTwoFactorChallenge(
        { twoFactor },
        { token: retry.token, nowIso: "2026-01-01T00:01:00.000Z" },
      ),
    ).resolves.toEqual({ ok: false, reason: "invalid_or_expired" });
  });
});
