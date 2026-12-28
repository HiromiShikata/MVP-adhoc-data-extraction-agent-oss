import { isInvitationUsable } from "../invitation/accountInvitation";
import type { PasswordHasher } from "../password/passwordHash";
import type { AccountInvitationRepository } from "./adapter-interface/repository/AccountInvitationRepository";
import type { UserRepository } from "./adapter-interface/repository/UserRepository";

type AcceptInput = { tokenHash: string; password: string; nowIso: string };
type AcceptResult =
  | { ok: true; userId: string }
  | {
      ok: false;
      reason: "not_found" | "expired" | "already_used" | "user_not_found";
    };

export const acceptAccountInvitation = async (
  dependencies: {
    invitations: AccountInvitationRepository;
    users: UserRepository;
    passwordHasher: Pick<PasswordHasher, "hashPassword">;
  },
  input: AcceptInput,
): Promise<AcceptResult> => {
  const invitation = await dependencies.invitations.findByTokenHash(
    input.tokenHash,
  );
  if (!invitation) return { ok: false, reason: "not_found" };
  if (invitation.usedAt !== null) return { ok: false, reason: "already_used" };
  if (!isInvitationUsable(invitation, input.nowIso))
    return { ok: false, reason: "expired" };
  const user = await dependencies.users.findById(invitation.userId);
  if (!user) return { ok: false, reason: "user_not_found" };
  await dependencies.users.save({
    ...user,
    passwordHash: await dependencies.passwordHasher.hashPassword(
      input.password,
    ),
  });
  await dependencies.invitations.markUsed(invitation.id, input.nowIso);
  return { ok: true, userId: user.id };
};
