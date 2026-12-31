import type { SignupVerificationMailer } from "./adapter-interface/mail/SignupVerificationMailer";
import type {
  SignupRecord,
  SignupRepository,
} from "./adapter-interface/repository/SignupRepository";

const emailPattern = /^[^@\s]+@[^@\s]+$/;
const sha256Hex = async (value: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");

export const startSignup = async (
  deps: {
    signups: Pick<SignupRepository, "save">;
    mailer: SignupVerificationMailer;
    clock: () => Date;
    newToken: () => string;
  },
  input: { email: string },
) => {
  if (!emailPattern.test(input.email))
    return { ok: false as const, reason: "invalid_email" as const };
  const token = deps.newToken();
  const expiresAt = new Date(
    deps.clock().getTime() + 24 * 60 * 60 * 1000,
  ).toISOString();
  const record: SignupRecord = {
    id: crypto.randomUUID(),
    email: input.email,
    tokenHash: await sha256Hex(token),
    expiresAt,
    verifiedAt: null,
    completedAt: null,
  };
  await deps.signups.save(record);
  await deps.mailer.sendVerificationEmail({
    email: input.email,
    token,
    expiresAt,
  });
  return { ok: true as const };
};
