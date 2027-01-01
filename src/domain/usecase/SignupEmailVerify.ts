import type { SignupRepository } from "./adapter-interface/repository/SignupRepository";
import { sha256Hex } from "./signupCode";

export const maxSignupCodeAttempts = 5;

export const verifySignupEmail = async (
  deps: {
    signups: Pick<
      SignupRepository,
      "findById" | "markVerified" | "incrementFailedAttempts"
    >;
    clock: () => Date;
  },
  input: { signupId: string; code: string },
) => {
  const record = await deps.signups.findById(input.signupId);
  if (!record)
    return { ok: false as const, reason: "signup_not_found" as const };
  if (record.completedAt)
    return { ok: false as const, reason: "already_completed" as const };
  if (record.verifiedAt)
    return { ok: false as const, reason: "already_verified" as const };
  if (record.failedAttempts >= maxSignupCodeAttempts)
    return { ok: false as const, reason: "too_many_attempts" as const };
  if (record.expiresAt <= deps.clock().toISOString())
    return { ok: false as const, reason: "code_expired" as const };
  if ((await sha256Hex(input.code)) !== record.codeHash) {
    const attempts = await deps.signups.incrementFailedAttempts(record.id);
    return attempts >= maxSignupCodeAttempts
      ? { ok: false as const, reason: "too_many_attempts" as const }
      : { ok: false as const, reason: "code_mismatch" as const };
  }
  const verifiedAt = deps.clock().toISOString();
  await deps.signups.markVerified(record.id, verifiedAt);
  return { ok: true as const, signupId: record.id };
};
