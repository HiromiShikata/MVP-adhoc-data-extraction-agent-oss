import { sha256Hex } from "../crypto/sha256Hex";
import type { TwoFactorRepository } from "./adapter-interface/repository/TwoFactorRepository";

const tokenBytes = 32;
const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const hashToken = (token: string) => sha256Hex(token);
type Dependencies = { twoFactor: TwoFactorRepository };
export const issueTwoFactorChallenge = async (
  deps: Dependencies,
  input: { userId: string; mode: "verify" | "enroll"; nowIso: string },
) => {
  const bytes = new Uint8Array(tokenBytes);
  crypto.getRandomValues(bytes);
  const token = base64Url(bytes);
  const expiresAt = new Date(
    Date.parse(input.nowIso) + 5 * 60 * 1000,
  ).toISOString();
  await deps.twoFactor.saveChallenge({
    tokenHash: await hashToken(token),
    userId: input.userId,
    mode: input.mode,
    expiresAt,
    failedAttempts: 0,
  });
  return { token, expiresAt };
};
export const resolveTwoFactorChallenge = async (
  deps: Dependencies,
  input: { token: string; nowIso: string },
) => {
  const record = await deps.twoFactor.findChallengeByTokenHash(
    await hashToken(input.token),
  );
  if (!record || record.expiresAt <= input.nowIso) {
    if (record) await deps.twoFactor.deleteChallenge(record.tokenHash);
    return { ok: false as const, reason: "invalid_or_expired" as const };
  }
  return { ok: true as const, userId: record.userId, mode: record.mode };
};
export const recordTwoFactorChallengeFailure = async (
  deps: Dependencies,
  input: { token: string },
) => {
  const tokenHash = await hashToken(input.token);
  const record = await deps.twoFactor.findChallengeByTokenHash(tokenHash);
  if (!record) return;
  const failedAttempts = record.failedAttempts + 1;
  if (failedAttempts >= 5) await deps.twoFactor.deleteChallenge(tokenHash);
  else await deps.twoFactor.updateChallenge({ ...record, failedAttempts });
};
export const completeTwoFactorChallenge = async (
  deps: Dependencies,
  input: { token: string },
) => deps.twoFactor.deleteChallenge(await hashToken(input.token));
