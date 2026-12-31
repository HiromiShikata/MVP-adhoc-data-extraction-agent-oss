import type {
  SignupVerificationMailer,
  SignupVerificationMessage,
} from "../usecase/adapter-interface/mail/SignupVerificationMailer";
import type { EmailSender } from "./EmailSender";

export class SignupVerificationEmailMailer implements SignupVerificationMailer {
  constructor(
    private readonly deps: {
      emailSender: EmailSender;
      from: string;
      publicBaseUrl: string;
    },
  ) {}
  async sendVerificationEmail(message: SignupVerificationMessage) {
    const link = `${this.deps.publicBaseUrl}/signup/verify-email?token=${encodeURIComponent(message.token)}`;
    const result = await this.deps.emailSender.send({
      from: this.deps.from,
      to: message.email,
      subject: "メールアドレスの確認",
      textBody: `次のリンクを開き、メールアドレスを確認してください。\n${link}\n\nこのリンクは ${message.expiresAt} まで有効です。`,
    });
    if (result.status === "failed")
      throw new Error(`Signup verification email failed: ${result.reason}`);
  }
}
