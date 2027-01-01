import type { SignupVerificationMailer } from "./adapter-interface/mail/SignupVerificationMailer";
import type {
  SignupRecord,
  SignupRepository,
} from "./adapter-interface/repository/SignupRepository";
import { newSixDigitCode, sha256Hex } from "./signupCode";

const emailPattern = /^[^@\s]+@[^@\s]+$/;

export const startSignup = async (
  deps: {
    signups: Pick<SignupRepository, "save">;
    mailer: SignupVerificationMailer;
    clock: () => Date;
    newId: () => string;
  },
  input: { email: string },
) => {
  if (!emailPattern.test(input.email))
    return { ok: false as const, reason: "invalid_email" as const };
  const code = newSixDigitCode();
  const expiresAt = new Date(
    deps.clock().getTime() + 30 * 60 * 1000,
  ).toISOString();
  const record: SignupRecord = {
    id: deps.newId(),
    email: input.email,
    codeHash: await sha256Hex(code),
    failedAttempts: 0,
    expiresAt,
    verifiedAt: null,
    completedAt: null,
  };
  await deps.signups.save(record);
  await deps.mailer.sendVerificationEmail({
    email: input.email,
    code,
    expiresAt,
  });
  return { ok: true as const, signupId: record.id, expiresAt };
};
