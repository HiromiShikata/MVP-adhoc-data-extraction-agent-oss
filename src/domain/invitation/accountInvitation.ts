export type AccountInvitation = {
  expiresAt: string;
  usedAt: string | null;
};

export const invitationExpiresAt = (issuedAtIso: string): string =>
  new Date(new Date(issuedAtIso).getTime() + 72 * 60 * 60 * 1000).toISOString();

export const isInvitationUsable = (
  invitation: AccountInvitation,
  nowIso: string,
): boolean => invitation.usedAt === null && nowIso < invitation.expiresAt;
