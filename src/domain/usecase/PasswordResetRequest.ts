import { passwordResetTokenHash } from "../passwordReset/passwordResetTokenHash";
import type { PasswordResetTokenRepository } from "./adapter-interface/repository/PasswordResetTokenRepository";
import type { TenantIdentityProviderRepository } from "./adapter-interface/repository/TenantIdentityProviderRepository";
import type { UserRepository } from "./adapter-interface/repository/UserRepository";
import { isPasswordLoginBlockedBySso } from "./SsoPasswordLoginPolicy";

export type PasswordResetRequestInput = { email: string; nowIso: string };
export type PasswordResetRequestResult =
  | {
      kind: "issued";
      userId: string;
      email: string;
      rawToken: string;
      expiresAt: string;
      tokenId: string;
    }
  | {
      kind: "not_issued";
      reason: "unknown_email" | "suspended" | "sso_only" | "cooldown";
    };

export const requestPasswordReset = async (
  deps: {
    users: UserRepository;
    passwordResetTokens: PasswordResetTokenRepository;
    identityProviders: TenantIdentityProviderRepository;
    newId: () => string;
    newToken: () => string;
  },
  input: PasswordResetRequestInput,
): Promise<PasswordResetRequestResult> => {
  const user = await deps.users.findByEmail(input.email);
  if (!user) return { kind: "not_issued", reason: "unknown_email" };
  if (user.suspended) return { kind: "not_issued", reason: "suspended" };
  if (
    await isPasswordLoginBlockedBySso(
      { identityProviders: deps.identityProviders },
      { tenantId: user.tenantId, isSuperAdmin: user.isSuperAdmin },
    )
  )
    return { kind: "not_issued", reason: "sso_only" };
  const latestRequestedAt =
    await deps.passwordResetTokens.latestRequestedAtForUser(user.id);
  if (
    latestRequestedAt !== null &&
    Date.parse(input.nowIso) - Date.parse(latestRequestedAt) < 60_000
  )
    return { kind: "not_issued", reason: "cooldown" };
  const rawToken = deps.newToken();
  const tokenId = deps.newId();
  const expiresAt = new Date(
    Date.parse(input.nowIso) + 60 * 60 * 1000,
  ).toISOString();
  await deps.passwordResetTokens.invalidateUnusedForUser(user.id, input.nowIso);
  await deps.passwordResetTokens.save({
    id: tokenId,
    userId: user.id,
    tokenHash: await passwordResetTokenHash(rawToken),
    requestedAt: input.nowIso,
    expiresAt,
    usedAt: null,
  });
  return {
    kind: "issued",
    userId: user.id,
    email: user.email,
    rawToken,
    expiresAt,
    tokenId,
  };
};
