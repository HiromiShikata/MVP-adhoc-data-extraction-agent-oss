import { describe, expect, it } from "vitest";
import { InMemoryEmailSender } from "../mail/InMemoryEmailSender";
import { InMemoryOperatorErrorRecordRepository } from "./InMemoryOperatorErrorRecordRepository";
import {
  notifyOperatorImmediately,
  runDailyOperatorDigest,
} from "./notifyOperator";
import type { OperatorErrorRecord } from "./OperatorErrorRecordRepository";

const occurredAt = "2026-01-01T00:00:00.000Z";
const records: OperatorErrorRecord[] = [
  {
    id: "one",
    occurredAt,
    category: "clientError",
    detail: "GET / 400",
    summarizedAt: null,
  },
  {
    id: "two",
    occurredAt,
    category: "clientError",
    detail: "GET / 400",
    summarizedAt: null,
  },
  {
    id: "three",
    occurredAt,
    category: "clientError",
    detail: "POST / 401",
    summarizedAt: null,
  },
];

describe("operator notification", () => {
  it("sends an immediate category notice", async () => {
    const emailSender = new InMemoryEmailSender();
    const result = await notifyOperatorImmediately(
      {
        emailSender,
        operatorEmail: "operator@example.invalid",
        mailFrom: "from@example.invalid",
      },
      { category: "serverError", detail: "boom", occurredAt },
    );
    expect(result.status).toBe("sent");
    expect(emailSender.sent[0]).toMatchObject({
      to: "operator@example.invalid",
      subject: "[データ抽出] serverError",
    });
    expect(emailSender.sent[0]?.textBody).toContain("boom");
  });

  it.each([
    [
      "operatorEmail",
      { operatorEmail: null, mailFrom: "from@example.invalid" },
    ],
    ["mailFrom", { operatorEmail: "operator@example.invalid", mailFrom: null }],
  ] as const)(
    "fails without %s and does not send",
    async (_setting, configuration) => {
      const emailSender = new InMemoryEmailSender();
      const result = await notifyOperatorImmediately(
        { emailSender, ...configuration },
        { category: "serverError", detail: "boom", occurredAt },
      );
      expect(result.status).toBe("failed");
      expect(emailSender.sent).toHaveLength(0);
    },
  );

  it("returns sender failure", async () => {
    const result = await notifyOperatorImmediately(
      {
        emailSender: new InMemoryEmailSender("SES failed"),
        operatorEmail: "operator@example.invalid",
        mailFrom: "from@example.invalid",
      },
      { category: "serverError", detail: "boom", occurredAt },
    );
    expect(result).toEqual({ status: "failed", reason: "SES failed" });
  });

  it("returns noRecords without sending", async () => {
    const emailSender = new InMemoryEmailSender();
    const result = await runDailyOperatorDigest({
      records: new InMemoryOperatorErrorRecordRepository(),
      emailSender,
      operatorEmail: "operator@example.invalid",
      mailFrom: "from@example.invalid",
      now: new Date(occurredAt),
    });
    expect(result).toEqual({ status: "noRecords" });
    expect(emailSender.sent).toHaveLength(0);
  });

  it("groups records, sends once, and marks exactly sent records", async () => {
    const repository = new InMemoryOperatorErrorRecordRepository(records);
    const emailSender = new InMemoryEmailSender();
    const result = await runDailyOperatorDigest({
      records: repository,
      emailSender,
      operatorEmail: "operator@example.invalid",
      mailFrom: "from@example.invalid",
      now: new Date("2026-01-02T00:00:00.000Z"),
    });
    expect(result).toEqual({ status: "sent", recordCount: 3 });
    expect(emailSender.sent).toHaveLength(1);
    expect(emailSender.sent[0]?.textBody).toContain("GET / 400");
    expect(emailSender.sent[0]?.textBody).toContain("2");
    expect(await repository.findUnsummarized()).toHaveLength(0);
  });

  it("digests only client errors and leaves scheduled job failures unsummarized", async () => {
    const scheduledJobFailure = {
      id: "scheduled-job-failure",
      occurredAt: "2026-01-01T01:00:00.000Z",
      category: "scheduledJobFailure" as const,
      detail: "operatorDailyDigest: boom",
      summarizedAt: null,
    };
    const clientError = {
      id: "client-error",
      occurredAt: "2026-01-01T02:00:00.000Z",
      category: "clientError" as const,
      detail: "POST /api/sources 400 error",
      summarizedAt: null,
    };
    const repository = new InMemoryOperatorErrorRecordRepository([
      scheduledJobFailure,
      clientError,
    ]);
    const emailSender = new InMemoryEmailSender();
    const result = await runDailyOperatorDigest({
      records: repository,
      emailSender,
      operatorEmail: "operator@example.invalid",
      mailFrom: "from@example.invalid",
      now: new Date("2026-01-02T00:00:00.000Z"),
    });

    expect(result).toEqual({ status: "sent", recordCount: 1 });
    expect(emailSender.sent).toHaveLength(1);
    expect(emailSender.sent[0]?.textBody).toContain(
      "POST /api/sources 400 error",
    );
    expect(emailSender.sent[0]?.textBody).not.toContain(
      "operatorDailyDigest: boom",
    );
    expect(await repository.findUnsummarized()).toEqual([scheduledJobFailure]);

    const scheduledJobFailureOnly = new InMemoryOperatorErrorRecordRepository([
      scheduledJobFailure,
    ]);
    const emptyEmailSender = new InMemoryEmailSender();
    const emptyResult = await runDailyOperatorDigest({
      records: scheduledJobFailureOnly,
      emailSender: emptyEmailSender,
      operatorEmail: "operator@example.invalid",
      mailFrom: "from@example.invalid",
      now: new Date("2026-01-02T00:00:00.000Z"),
    });

    expect(emptyResult).toEqual({ status: "noRecords" });
    expect(emptyEmailSender.sent).toHaveLength(0);
  });

  it("does not mark records when digest delivery fails", async () => {
    const repository = new InMemoryOperatorErrorRecordRepository(records);
    const result = await runDailyOperatorDigest({
      records: repository,
      emailSender: new InMemoryEmailSender("failed"),
      operatorEmail: "operator@example.invalid",
      mailFrom: "from@example.invalid",
      now: new Date(occurredAt),
    });
    expect(result).toEqual({ status: "failed", reason: "failed" });
    expect(await repository.findUnsummarized()).toHaveLength(3);
  });
});
