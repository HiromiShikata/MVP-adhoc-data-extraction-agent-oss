export type SsoSaveCommand =
  | {
      kind: "put";
      body: {
        issuer: string;
        clientId: string;
        clientSecret: string | null;
        enforceSso: boolean;
      };
    }
  | { kind: "delete" };
export type SsoSaveRequest = SsoSaveCommand | { kind: "none" };

export const ssoSaveRequestFor = (input: {
  enabled: boolean;
  configured: boolean;
  issuer: string;
  clientId: string;
  clientSecret: string;
  enforceSso: boolean;
}): SsoSaveRequest => {
  if (input.enabled)
    return {
      kind: "put",
      body: {
        issuer: input.issuer,
        clientId: input.clientId,
        clientSecret: input.clientSecret === "" ? null : input.clientSecret,
        enforceSso: input.enforceSso,
      },
    };
  return input.configured ? { kind: "delete" } : { kind: "none" };
};
