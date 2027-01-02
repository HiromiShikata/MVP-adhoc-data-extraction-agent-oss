export type PasswordResetRequestForm = { email: string };
export type PasswordResetRequestConfig = { passwordResetEnabled: boolean };
export type PasswordResetRequestOutcome = "submitted" | "failed";

export const settlePasswordResetRequest = async (
  sendRequest: () => Promise<unknown>,
): Promise<PasswordResetRequestOutcome> => {
  try {
    await sendRequest();
    return "submitted";
  } catch {
    return "failed";
  }
};
