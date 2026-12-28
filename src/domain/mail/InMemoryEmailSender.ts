import type { EmailMessage, EmailSender, EmailSendResult } from "./EmailSender";
export class InMemoryEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = [];
  constructor(private readonly failure?: string) {}
  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (this.failure) return { status: "failed", reason: this.failure };
    this.sent.push(message);
    return { status: "sent", messageId: `in-memory-${this.sent.length}` };
  }
}
