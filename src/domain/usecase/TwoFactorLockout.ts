import type { TwoFactorRepository } from "./adapter-interface/repository/TwoFactorRepository";

export const maxFailedTwoFactorAttemptsPerUser = 5;
export const twoFactorLockoutSeconds = 15 * 60;
export const maxTwoFactorLockoutSeconds = 24 * 60 * 60;

type Dependencies = { twoFactor: TwoFactorRepository };

export const twoFactorLockoutSecondsOf = (lockCount: number): number =>
  Math.min(
    twoFactorLockoutSeconds * 2 ** (lockCount - 1),
    maxTwoFactorLockoutSeconds,
  );

const twoFactorLockCountsUntilCap =
  1 +
  Math.ceil(Math.log2(maxTwoFactorLockoutSeconds / twoFactorLockoutSeconds));

export const twoFactorLockedUntilCandidatesOf = (nowIso: string): string[] =>
  Array.from({ length: twoFactorLockCountsUntilCap }, (_, index) =>
    new Date(
      Date.parse(nowIso) + twoFactorLockoutSecondsOf(index + 1) * 1000,
    ).toISOString(),
  );

export const isTwoFactorLockedOut = async (
  deps: Dependencies,
  input: { userId: string; nowIso: string },
): Promise<boolean> => {
  const record = await deps.twoFactor.findLockout(input.userId);
  return Boolean(record?.lockedUntil && record.lockedUntil > input.nowIso);
};

export const recordTwoFactorUserFailure = (
  deps: Dependencies,
  input: { userId: string; nowIso: string },
): Promise<number | null> =>
  deps.twoFactor.reserveTwoFactorAttempt({
    userId: input.userId,
    nowIso: input.nowIso,
    maxAttempts: maxFailedTwoFactorAttemptsPerUser,
    lockedUntilCandidates: twoFactorLockedUntilCandidatesOf(input.nowIso),
  });

export const clearTwoFactorUserFailures = async (
  deps: Dependencies,
  input: { userId: string },
): Promise<void> => {
  await deps.twoFactor.clearLockout(input.userId);
};
