export type SignupVerificationMessage = {
  email: string;
  token: string;
  expiresAt: string;
};

export interface SignupVerificationMailer {
  sendVerificationEmail(message: SignupVerificationMessage): Promise<void>;
}
