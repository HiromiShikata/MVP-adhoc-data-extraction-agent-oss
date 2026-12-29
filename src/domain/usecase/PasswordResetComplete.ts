import {
  type PasswordHasher,
  productionPasswordHasher,
} from "../password/passwordHash";
import { passwordResetTokenHash } from "../passwordReset/passwordResetTokenHash";
import type { PasswordResetTokenRepository } from "./adapter-interface/repository/PasswordResetTokenRepository";
import type { SessionRepository } from "./adapter-interface/repository/SessionRepository";
import type { UserRepository } from "./adapter-interface/repository/UserRepository";

export type PasswordResetCompleteResult =
  | { ok: true; userId: string }
  | {
      ok: false;
      reason: "invalid" | "expired" | "used" | "password_too_short";
    };

export const completePasswordReset = async (
  deps: {
    users: UserRepository;
    sessions: SessionRepository;
    passwordResetTokens: PasswordResetTokenRepository;
    passwordHasher?: Pick<PasswordHasher, "hashPassword">;
  },
  input: { rawToken: string; password: string; nowIso: string },
): Promise<PasswordResetCompleteResult> => {
  const record = await deps.passwordResetTokens.findByTokenHash(
    await passwordResetTokenHash(input.rawToken),
  );
  if (!record) return { ok: false, reason: "invalid" };
  if (record.usedAt !== null) return { ok: false, reason: "used" };
  if (record.expiresAt <= input.nowIso) return { ok: false, reason: "expired" };
  if (input.password.length < 12)
    return { ok: false, reason: "password_too_short" };
  if (!(await deps.passwordResetTokens.markUsed(record.id, input.nowIso)))
    return { ok: false, reason: "used" };
  const user = await deps.users.findById(record.userId);
  if (!user) return { ok: false, reason: "invalid" };
  await deps.users.save({
    ...user,
    passwordHash: await (
      deps.passwordHasher ?? productionPasswordHasher
    ).hashPassword(input.password),
  });
  await deps.sessions.revokeAllForUser(record.userId);
  return { ok: true, userId: record.userId };
};
