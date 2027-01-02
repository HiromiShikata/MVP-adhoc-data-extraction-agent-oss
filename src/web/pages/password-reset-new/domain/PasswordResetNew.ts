export type PasswordResetNewForm = { password: string; confirmation: string };
export type PasswordResetNewState =
  | { kind: "loading" }
  | { kind: "usable" }
  | { kind: "completed" }
  | { kind: "invalid" | "expired" | "used" };
