import { describe, expect, it } from "vitest";
import { AmazonSesEmailSender } from "./AmazonSesEmailSender";

const endpoint = process.env.SES_TEST_ENDPOINT;

describe("Amazon SES email sender against a disposable SES-compatible server", () => {
  if (!endpoint)
    it("requires SES_TEST_ENDPOINT", () => {
      throw new Error(
        "SES_TEST_ENDPOINT is required: start an SES-compatible server and set its base URL",
      );
    });
  else {
    const sender = new AmazonSesEmailSender({
      region: "ap-northeast-1",
      endpoint,
      credentials: { accessKeyId: "AKIDTEST", secretAccessKey: "test-secret" },
      fetch: globalThis.fetch,
      now: () => new Date(),
    });
    const message = {
      from: "noreply@example.com",
      to: "operator@example.invalid",
      subject: "integration",
      textBody: "integration body",
    };

    it("is accepted and returns a MessageId for a verified sender", async () => {
      const result = await sender.send(message);
      expect(result.status).toBe("sent");
      if (result.status === "sent") expect(result.messageId).toMatch(/\S/);
    });

    it("maps a rejected sender identity to failed with the HTTP status", async () => {
      const result = await sender.send({
        ...message,
        from: "unverified@example.invalid",
      });
      expect(result.status).toBe("failed");
      if (result.status === "failed")
        expect(result.reason).toMatch(/^HTTP 400: /);
    });
  }
});
