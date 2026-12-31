import { describe, expect, it } from "vitest";
import type { EmailMessage, EmailSender, EmailSendResult } from "./EmailSender";
import { SignupVerificationEmailMailer } from "./SignupVerificationEmailMailer";

const sender = (result: EmailSendResult) => {
  const sent: EmailMessage[] = [];
  const emailSender: EmailSender = {
    send: async (message) => {
      sent.push(message);
      return result;
    },
  };
  return { emailSender, sent };
};

describe("SignupVerificationEmailMailer", () => {
  const message = {
    email: "new.user@example.invalid",
    token: "token a/b+c",
    expiresAt: "2026-01-02T00:00:00.000Z",
  };

  it("sends the verification link built from the public base URL", async () => {
    const { emailSender, sent } = sender({ status: "sent", messageId: "m-1" });
    const mailer = new SignupVerificationEmailMailer({
      emailSender,
      from: "noreply.test@example.invalid",
      publicBaseUrl: "https://app.example.invalid",
    });

    await mailer.sendVerificationEmail(message);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: "noreply.test@example.invalid",
      to: "new.user@example.invalid",
    });
    expect(sent[0].textBody).toContain(
      "https://app.example.invalid/signup/verify-email?token=token%20a%2Fb%2Bc",
    );
    expect(sent[0].textBody).toContain("2026-01-02T00:00:00.000Z");
  });

  it("throws with the reason when the email sender reports a failure", async () => {
    const { emailSender } = sender({ status: "failed", reason: "ses-down" });
    const mailer = new SignupVerificationEmailMailer({
      emailSender,
      from: "noreply.test@example.invalid",
      publicBaseUrl: "https://app.example.invalid",
    });

    await expect(mailer.sendVerificationEmail(message)).rejects.toThrow(
      "ses-down",
    );
  });
});
