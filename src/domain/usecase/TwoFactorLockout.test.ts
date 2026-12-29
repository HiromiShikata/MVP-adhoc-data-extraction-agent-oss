import { describe, expect, it } from "vitest";
import type {
  TwoFactorAttemptReservationInput,
  TwoFactorLockoutRecord,
  TwoFactorRepository,
} from "./adapter-interface/repository/TwoFactorRepository";
import {
  clearTwoFactorUserFailures,
  isTwoFactorLockedOut,
  maxFailedTwoFactorAttemptsPerUser,
  recordTwoFactorUserFailure,
  twoFactorLockoutSeconds,
} from "./TwoFactorLockout";

const repositoryWithLockouts = () => {
  const lockouts = new Map<string, TwoFactorLockoutRecord>();
  const lockCounts = new Map<string, number>();
  const twoFactor = {
    findLockout: async (userId: string) => lockouts.get(userId) ?? null,
    reserveTwoFactorAttempt: async (
      input: TwoFactorAttemptReservationInput,
    ) => {
      const current = lockouts.get(input.userId);
      if (current?.lockedUntil && current.lockedUntil > input.nowIso)
        return null;
      const failedAttempts = (current?.failedAttempts ?? 0) + 1;
      const lockCount = lockCounts.get(input.userId) ?? 0;
      const locks = failedAttempts >= input.maxAttempts;
      lockCounts.set(input.userId, locks ? lockCount + 1 : lockCount);
      lockouts.set(input.userId, {
        userId: input.userId,
        failedAttempts,
        lockedUntil: locks
          ? (input.lockedUntilCandidates[
              Math.min(lockCount, input.lockedUntilCandidates.length - 1)
            ] ?? null)
          : (current?.lockedUntil ?? null),
      });
      return failedAttempts;
    },
    clearLockout: async (userId: string) => {
      lockCounts.set(userId, 0);
      lockouts.set(userId, { userId, failedAttempts: 0, lockedUntil: null });
    },
  } as unknown as TwoFactorRepository;
  return { twoFactor };
};

const nowIso = "2026-01-01T00:00:00.000Z";

describe("two-factor lockout per user", () => {
  it("locks the user after the maximum number of failures across challenges", async () => {
    const deps = repositoryWithLockouts();
    for (let i = 0; i < maxFailedTwoFactorAttemptsPerUser - 1; i += 1)
      await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso });
    expect(await isTwoFactorLockedOut(deps, { userId: "u1", nowIso })).toBe(
      false,
    );
    await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso });
    expect(await isTwoFactorLockedOut(deps, { userId: "u1", nowIso })).toBe(
      true,
    );
  });

  it("unlocks after the lockout period has passed", async () => {
    const deps = repositoryWithLockouts();
    for (let i = 0; i < maxFailedTwoFactorAttemptsPerUser; i += 1)
      await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso });
    const after = new Date(
      Date.parse(nowIso) + (twoFactorLockoutSeconds + 1) * 1000,
    ).toISOString();
    expect(
      await isTwoFactorLockedOut(deps, { userId: "u1", nowIso: after }),
    ).toBe(false);
  });

  it("clears the failure count after a successful verification", async () => {
    const deps = repositoryWithLockouts();
    for (let i = 0; i < maxFailedTwoFactorAttemptsPerUser - 1; i += 1)
      await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso });
    await clearTwoFactorUserFailures(deps, { userId: "u1" });
    await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso });
    expect(await isTwoFactorLockedOut(deps, { userId: "u1", nowIso })).toBe(
      false,
    );
  });

  it("keeps lockouts separate per user", async () => {
    const deps = repositoryWithLockouts();
    for (let i = 0; i < maxFailedTwoFactorAttemptsPerUser; i += 1)
      await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso });
    expect(await isTwoFactorLockedOut(deps, { userId: "u2", nowIso })).toBe(
      false,
    );
  });
});

describe("two-factor lockout escalation", () => {
  const minuteMs = 60_000;
  const startMs = Date.parse(nowIso);
  const isoAt = (ms: number) => new Date(ms).toISOString();

  it("keeps the failure count after a lock expires, so the next failure is counted on top of the limit", async () => {
    const deps = repositoryWithLockouts();
    for (let i = 0; i < maxFailedTwoFactorAttemptsPerUser; i += 1)
      await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso });
    const expiredAt = isoAt(startMs + twoFactorLockoutSeconds * 1000);
    await expect(
      recordTwoFactorUserFailure(deps, { userId: "u1", nowIso: expiredAt }),
    ).resolves.toBe(maxFailedTwoFactorAttemptsPerUser + 1);
  });

  it("locks for 15 minutes from the fifth failure", async () => {
    const deps = repositoryWithLockouts();
    for (let i = 0; i < maxFailedTwoFactorAttemptsPerUser; i += 1)
      await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso });
    const record = await deps.twoFactor.findLockout("u1");
    expect(record?.lockedUntil).toBe(isoAt(startMs + 15 * minuteMs));
  });

  it("re-locks at once on a single failure after the lock expires", async () => {
    const deps = repositoryWithLockouts();
    for (let i = 0; i < maxFailedTwoFactorAttemptsPerUser; i += 1)
      await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso });
    const expiredAt = isoAt(startMs + 15 * minuteMs);
    await recordTwoFactorUserFailure(deps, { userId: "u1", nowIso: expiredAt });
    expect(
      await isTwoFactorLockedOut(deps, { userId: "u1", nowIso: expiredAt }),
    ).toBe(true);
  });

  it("doubles each further lock duration from 15 minutes and caps it at 24 hours", async () => {
    const expectedMinutes = [15, 30, 60, 120, 240, 480, 960, 1440, 1440];
    const deps = repositoryWithLockouts();
    const durations: number[] = [];
    let attemptMs = startMs;
    for (let lock = 0; lock < expectedMinutes.length; lock += 1) {
      const failures = lock === 0 ? maxFailedTwoFactorAttemptsPerUser : 1;
      for (let i = 0; i < failures; i += 1)
        await recordTwoFactorUserFailure(deps, {
          userId: "u1",
          nowIso: isoAt(attemptMs),
        });
      const record = await deps.twoFactor.findLockout("u1");
      const lockedUntilMs = Date.parse(record?.lockedUntil ?? "");
      durations.push((lockedUntilMs - attemptMs) / minuteMs);
      attemptMs = lockedUntilMs;
    }
    expect(durations).toEqual(expectedMinutes);
  });
});
