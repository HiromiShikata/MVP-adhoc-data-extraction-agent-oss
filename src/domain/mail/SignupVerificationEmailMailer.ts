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
    },
  ) {}
  async sendVerificationEmail(message: SignupVerificationMessage) {
    const result = await this.deps.emailSender.send({
      from: this.deps.from,
      to: message.email,
      subject: "メールアドレスの確認コード",
      textBody: `次の 6 桁のコードを入力して、メールアドレスを確認してください。\n\n${message.code}\n\nこのコードは ${message.expiresAt} まで有効です。心当たりがない場合は、このメールを無視してください。`,
    });
    if (result.status === "failed")
      throw new Error(`Signup verification email failed: ${result.reason}`);
  }
}
