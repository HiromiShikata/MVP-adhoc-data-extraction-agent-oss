import type { EmailMessage } from "../mail/EmailSender";

export const passwordResetMailMessage = (input: {
  from: string;
  to: string;
  baseUrl: string;
  rawToken: string;
}): EmailMessage => ({
  from: input.from,
  to: input.to,
  subject: "パスワードの再設定",
  textBody: `パスワードの再設定をご依頼いただきありがとうございます。\n以下のリンクから新しいパスワードを設定してください。\n${input.baseUrl}/password/reset/new?token=${input.rawToken}\nこのリンクは60 分で無効になるため、お早めに設定してください。\n心当たりがなければ何もしないでください。`,
});
