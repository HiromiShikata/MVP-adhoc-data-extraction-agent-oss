export type SsoSaveBody = {
  issuer: string;
  clientId: string;
  clientSecret: string | null;
  enforceSso: boolean;
};

export const ssoSaveBodyFor = (input: {
  issuer: string;
  clientId: string;
  clientSecret: string;
  enforceSso: boolean;
}): SsoSaveBody => ({
  issuer: input.issuer,
  clientId: input.clientId,
  clientSecret: input.clientSecret === "" ? null : input.clientSecret,
  enforceSso: input.enforceSso,
});
