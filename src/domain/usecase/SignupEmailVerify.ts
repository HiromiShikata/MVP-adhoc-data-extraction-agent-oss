import type { SignupRepository } from "./adapter-interface/repository/SignupRepository";

export const verifySignupEmail = async (
  deps: {
    signups: Pick<SignupRepository, "findByTokenHash" | "markVerified">;
    clock: () => Date;
  },
  input: { token: string },
) => {
  const record = await deps.signups.findByTokenHash(input.token);
  if (!record)
    return { ok: false as const, reason: "token_not_found" as const };
  if (record.completedAt)
    return { ok: false as const, reason: "token_already_used" as const };
  if (record.verifiedAt)
    return { ok: false as const, reason: "token_already_used" as const };
  if (record.expiresAt <= deps.clock().toISOString())
    return { ok: false as const, reason: "token_expired" as const };
  const verifiedAt = deps.clock().toISOString();
  await deps.signups.markVerified(record.id, verifiedAt);
  return { ok: true as const, signupId: record.id };
};
