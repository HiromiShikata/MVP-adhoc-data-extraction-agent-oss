import type {
  EmailMessage,
  EmailSender,
  EmailSendResult,
} from "../../domain/mail/EmailSender";
import { type AwsCredentials, signAwsRequest } from "./awsSigV4";
export class AmazonSesEmailSender implements EmailSender {
  constructor(
    private readonly options: {
      region: string;
      endpoint?: string;
      credentials: AwsCredentials;
      fetch: typeof fetch;
      now: () => Date;
    },
  ) {}
  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (!this.options.region)
      return { status: "failed", reason: "Missing SES_REGION" };
    if (!this.options.credentials.accessKeyId)
      return { status: "failed", reason: "Missing AWS_ACCESS_KEY_ID" };
    if (!this.options.credentials.secretAccessKey)
      return { status: "failed", reason: "Missing AWS_SECRET_ACCESS_KEY" };
    const baseUrl =
      this.options.endpoint ??
      `https://email.${this.options.region}.amazonaws.com`;
    const url = `${baseUrl}/v2/email/outbound-emails`;
    const body = JSON.stringify({
      FromEmailAddress: message.from,
      Destination: { ToAddresses: [message.to] },
      Content: {
        Simple: {
          Subject: { Data: message.subject, Charset: "UTF-8" },
          Body: { Text: { Data: message.textBody, Charset: "UTF-8" } },
        },
      },
    });
    const signed = signAwsRequest({
      method: "POST",
      url,
      headers: { host: new URL(url).host, "content-type": "application/json" },
      body,
      region: this.options.region,
      service: "ses",
      credentials: this.options.credentials,
      now: this.options.now(),
    });
    const response = await this.options.fetch(url, {
      method: "POST",
      headers: signed,
      body,
    });
    if (!response.ok)
      return {
        status: "failed",
        reason: `HTTP ${response.status}: ${await response.text()}`,
      };
    const result = (await response.json()) as { MessageId?: unknown };
    if (typeof result.MessageId !== "string")
      return {
        status: "failed",
        reason: "SES response did not include MessageId",
      };
    return { status: "sent", messageId: result.MessageId };
  }
}
