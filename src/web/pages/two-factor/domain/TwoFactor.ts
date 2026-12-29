export type TwoFactorChallenge = {
  mode: "verify";
  challengeToken: string;
  expiresAt: string;
};

export type TwoFactorSetup = {
  secret: string;
  otpauthUri: string;
  recoveryCodes: string[];
};

export type LoggedInUser = { isSuperAdmin: boolean; tenantId: string | null };

export const destinationAfterLogin = (
  user: LoggedInUser | null | undefined,
): string =>
  user?.isSuperAdmin && !user.tenantId ? "/admin/tenants" : "/requests";
