export type SsoSaveResult =
  | "success"
  | "invalid_issuer"
  | "issuer_unreachable"
  | "client_secret_required"
  | "unavailable";
