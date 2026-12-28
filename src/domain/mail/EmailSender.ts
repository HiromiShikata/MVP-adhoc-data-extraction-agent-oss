export type EmailMessage = {
  from: string;
  to: string;
  subject: string;
  textBody: string;
};
export type EmailSendResult =
  { status: "sent"; messageId: string } | { status: "failed"; reason: string };
export interface EmailSender {
  send(message: EmailMessage): Promise<EmailSendResult>;
}
