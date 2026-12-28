import { describe, expect, it, vi } from "vitest";
import { AmazonSesEmailSender } from "./AmazonSesEmailSender";

const message = {
  from: "noreply@example.com",
  to: "operator@example.invalid",
  subject: "Subject",
  textBody: "Body",
};

const senderWith = (fetch: typeof globalThis.fetch) =>
  new AmazonSesEmailSender({
    region: "ap-northeast-1",
    credentials: {
      accessKeyId: "AKIDEXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
    },
    fetch,
    now: () => new Date("2015-08-30T12:36:00.000Z"),
  });

describe("Amazon SES email sender", () => {
  it("builds and signs a SendEmail request", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(JSON.stringify({ MessageId: "message-1" }), {
          status: 200,
        }),
    );
    const result = await senderWith(fetch).send(message);
    expect(result).toEqual({ status: "sent", messageId: "message-1" });
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe(
      "https://email.ap-northeast-1.amazonaws.com/v2/email/outbound-emails",
    );
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      FromEmailAddress: message.from,
      Destination: { ToAddresses: [message.to] },
      Content: {
        Simple: {
          Subject: { Data: message.subject, Charset: "UTF-8" },
          Body: { Text: { Data: message.textBody, Charset: "UTF-8" } },
        },
      },
    });
    const headers = new Headers(init?.headers);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("x-amz-date")).toBe("20150830T123600Z");
    expect(headers.get("x-amz-security-token")).toBeNull();
    expect(headers.get("authorization")).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20150830\/ap-northeast-1\/ses\/aws4_request, SignedHeaders=.*?, Signature=[0-9a-f]{64}$/,
    );
  });

  it("adds the session token only when credentials include one", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(JSON.stringify({ MessageId: "message-1" }), {
          status: 200,
        }),
    );
    const sender = new AmazonSesEmailSender({
      region: "us-east-1",
      credentials: {
        accessKeyId: "key",
        secretAccessKey: "secret",
        sessionToken: "session-token",
      },
      fetch,
      now: () => new Date("2026-01-01T00:00:00.000Z"),
    });
    await sender.send(message);
    expect(
      new Headers(fetch.mock.calls[0]?.[1]?.headers).get(
        "x-amz-security-token",
      ),
    ).toBe("session-token");
  });

  it("sends to the configured endpoint when one is given", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(JSON.stringify({ MessageId: "message-2" }), {
          status: 200,
        }),
    );
    const sender = new AmazonSesEmailSender({
      region: "ap-northeast-1",
      endpoint: "http://127.0.0.1:5055",
      credentials: {
        accessKeyId: "AKIDEXAMPLE",
        secretAccessKey: "secret",
      },
      fetch,
      now: () => new Date("2015-08-30T12:36:00.000Z"),
    });
    await expect(sender.send(message)).resolves.toEqual({
      status: "sent",
      messageId: "message-2",
    });
    expect(fetch.mock.calls[0]?.[0]).toBe(
      "http://127.0.0.1:5055/v2/email/outbound-emails",
    );
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get("host")).toBe(
      "127.0.0.1:5055",
    );
  });

  it("maps non-success responses to failed", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () => new Response("denied", { status: 403 }),
    );
    await expect(senderWith(fetch).send(message)).resolves.toEqual({
      status: "failed",
      reason: "HTTP 403: denied",
    });
  });

  it("propagates rejected fetches", async () => {
    const failure = new Error("network down");
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw failure;
    });
    await expect(senderWith(fetch).send(message)).rejects.toBe(failure);
  });
});
