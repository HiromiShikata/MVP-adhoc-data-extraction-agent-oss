import type { PasswordHasher } from "../password/passwordHash";
import type { SignupRepository } from "./adapter-interface/repository/SignupRepository";
import type { TenantRepository } from "./adapter-interface/repository/TenantRepository";
import type { UserRepository } from "./adapter-interface/repository/UserRepository";

export const minSignupPasswordLength = 8;
export const maxSignupPasswordLength = 128;

export const completeSignup = async (
  deps: {
    signups: Pick<
      SignupRepository,
      "findById" | "markCompleted" | "releaseCompletion"
    >;
    tenants: Pick<TenantRepository, "save">;
    users: Pick<UserRepository, "findByEmail" | "save">;
    clock: () => Date;
    newId: () => string;
    currentTermsVersion: string;
    monthlyAiCapUsdMicros: number;
    passwordHasher: Pick<PasswordHasher, "hashPassword">;
  },
  input: {
    signupId: string;
    ownerName: string;
    password: string;
    termsVersion: string;
    termsAgreed: boolean;
  },
) => {
  const signup = await deps.signups.findById(input.signupId);
  if (!signup)
    return { ok: false as const, reason: "signup_not_found" as const };
  if (!signup.verifiedAt)
    return { ok: false as const, reason: "email_not_verified" as const };
  if (
    input.password.length < minSignupPasswordLength ||
    input.password.length > maxSignupPasswordLength
  )
    return { ok: false as const, reason: "password_length_invalid" as const };
  if (!input.termsAgreed)
    return { ok: false as const, reason: "terms_not_agreed" as const };
  if (input.termsVersion !== deps.currentTermsVersion)
    return { ok: false as const, reason: "terms_version_mismatch" as const };
  if (signup.completedAt)
    return { ok: false as const, reason: "already_completed" as const };
  if (await deps.users.findByEmail(signup.email))
    return { ok: false as const, reason: "email_already_registered" as const };
  const termsAgreedAt = deps.clock().toISOString();
  const claimed = await deps.signups.markCompleted(
    input.signupId,
    termsAgreedAt,
  );
  if (!claimed)
    return { ok: false as const, reason: "already_completed" as const };
  const tenantId = deps.newId();
  const ownerUserId = deps.newId();
  try {
    await deps.tenants.save({
      id: tenantId,
      name: input.ownerName,
      suspended: false,
      monthlyAiCapUsdMicros: deps.monthlyAiCapUsdMicros,
      agreedTermsVersion: input.termsVersion,
      termsAgreedAt,
    });
    await deps.users.save({
      id: ownerUserId,
      tenantId,
      email: signup.email,
      displayName: input.ownerName,
      passwordHash: await deps.passwordHasher.hashPassword(input.password),
      isSuperAdmin: false,
      suspended: false,
      role: "Owner",
    });
  } catch (error) {
    await deps.signups.releaseCompletion(input.signupId, termsAgreedAt);
    throw error;
  }
  return { ok: true as const, tenantId, ownerUserId };
};
