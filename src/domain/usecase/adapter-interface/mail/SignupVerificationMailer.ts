export type SignupVerificationMessage = {
  email: string;
  code: string;
  expiresAt: string;
};

export interface SignupVerificationMailer {
  sendVerificationEmail(message: SignupVerificationMessage): Promise<void>;
}
