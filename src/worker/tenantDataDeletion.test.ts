import { describe, expect, it, vi } from "vitest";

const operatorState = vi.hoisted(() => ({
  records: [] as {
    id: string;
    occurredAt: string;
    category: string;
    detail: string;
    summarizedAt: string | null;
  }[],
  sent: [] as { from: string; to: string; subject: string; textBody: string }[],
}));

vi.mock("../domain/usecase/DeleteExpiredTenantData", () => ({
  deleteExpiredTenantData: vi.fn(async () => {
    throw new Error("retention deletion failed");
  }),
}));

vi.mock("../adapter/repository/D1OperatorErrorRecordRepository", () => ({
  D1OperatorErrorRecordRepository: class {
    async save(record: (typeof operatorState.records)[number]) {
      operatorState.records.push(record);
    }
    async findUnsummarized() {
      return operatorState.records.filter(
        (record) => record.summarizedAt === null,
      );
    }
    async markSummarized() {}
  },
}));

vi.mock("../adapter/mail/AmazonSesEmailSender", () => ({
  AmazonSesEmailSender: class {
    async send(message: (typeof operatorState.sent)[number]) {
      operatorState.sent.push(message);
      return { status: "sent", messageId: "message-1" };
    }
  },
}));

import { runScheduledTenantDataDeletion, scheduled } from "./index";

describe("runScheduledTenantDataDeletion", () => {
  it("runs only when tenant data deletion is explicitly enabled", async () => {
    const cases = [
      { flag: undefined, expectedRan: false },
      { flag: "", expectedRan: false },
      { flag: "false", expectedRan: false },
      { flag: "true", expectedRan: true },
    ];

    for (const testCase of cases) {
      const deleteExpired = vi.fn(async () => undefined);
      const environment = {
        DB: {},
        FILES: {},
        ...(testCase.flag === undefined
          ? {}
          : { TENANT_DATA_DELETION_ENABLED: testCase.flag }),
      } as Parameters<typeof runScheduledTenantDataDeletion>[0];

      const ran = await runScheduledTenantDataDeletion(
        environment,
        Date.UTC(2027, 0, 1),
        deleteExpired,
      );

      expect(ran).toBe(testCase.expectedRan);
      if (testCase.expectedRan) {
        expect(deleteExpired).toHaveBeenCalledOnce();
      } else {
        expect(deleteExpired).not.toHaveBeenCalled();
      }
    }
  });

  it("passes the scheduled time as an ISO string", async () => {
    const scheduledTime = Date.UTC(2027, 0, 1, 3, 0, 0);
    const deleteExpired = vi.fn(async () => undefined);
    const environment = {
      DB: {},
      FILES: {},
      TENANT_DATA_DELETION_ENABLED: "true",
    } as Parameters<typeof runScheduledTenantDataDeletion>[0];

    await runScheduledTenantDataDeletion(
      environment,
      scheduledTime,
      deleteExpired,
    );

    expect(deleteExpired).toHaveBeenCalledOnce();
    expect(deleteExpired.mock.calls[0]?.[1]).toBe(
      new Date(scheduledTime).toISOString(),
    );
  });

  it("records and emails a scheduled deletion failure", async () => {
    operatorState.records.length = 0;
    operatorState.sent.length = 0;
    const waitUntilPromises: Promise<unknown>[] = [];
    scheduled(
      {
        cron: "0 3 * * *",
        scheduledTime: Date.UTC(2027, 0, 1),
      } as ScheduledController,
      {
        DB: {},
        FILES: {},
        TENANT_DATA_DELETION_ENABLED: "true",
        OPERATOR_EMAIL: "operator@example.invalid",
        MAIL_FROM: "from@example.invalid",
      } as Parameters<typeof scheduled>[1],
      {
        waitUntil: (promise: Promise<unknown>) =>
          waitUntilPromises.push(promise),
      } as ExecutionContext,
    );

    await expect(waitUntilPromises[0]).rejects.toThrow();
    expect(operatorState.records).toHaveLength(1);
    expect(operatorState.records[0]?.category).toBe("scheduledJobFailure");
    expect(operatorState.sent).toHaveLength(1);
    expect(operatorState.sent[0]?.subject).toContain("scheduledJobFailure");
  });
});
