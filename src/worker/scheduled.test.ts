import { describe, expect, it, vi } from "vitest";
import { InMemoryEmailSender } from "../domain/mail/InMemoryEmailSender";
import { InMemoryOperatorErrorRecordRepository } from "../domain/operatorNotice/InMemoryOperatorErrorRecordRepository";
import { runScheduledJobs, type ScheduledJob } from "./scheduled";

const dependencies = () => ({
  records: new InMemoryOperatorErrorRecordRepository(),
  emailSender: new InMemoryEmailSender(),
  operatorEmail: "operator@example.invalid",
  mailFrom: "from@example.invalid",
  now: new Date("2026-01-02T00:00:00.000Z"),
});

describe("scheduled jobs", () => {
  it("runs only jobs whose cron matches", async () => {
    const matching = vi.fn(async () => undefined);
    const other = vi.fn(async () => undefined);
    await runScheduledJobs("0 1 * * *", dependencies(), [
      { name: "matching", cron: "0 1 * * *", run: matching },
      { name: "other", cron: "0 2 * * *", run: other },
    ]);
    expect(matching).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
  });

  it("runs all matching jobs even when one fails and propagates failure", async () => {
    const first = vi.fn(async () => {
      throw new Error("first failed");
    });
    const second = vi.fn(async () => undefined);
    const jobDependencies = dependencies();
    await expect(
      runScheduledJobs("daily", jobDependencies, [
        { name: "first", cron: "daily", run: first },
        { name: "second", cron: "daily", run: second },
      ] satisfies ScheduledJob[]),
    ).rejects.toThrow();
    expect(first).toHaveBeenCalledOnce();
    expect(second).toHaveBeenCalledOnce();
    expect(await jobDependencies.records.findUnsummarized()).toHaveLength(1);
    expect(jobDependencies.emailSender.sent).toHaveLength(1);
    expect(jobDependencies.emailSender.sent[0]?.subject).toContain(
      "scheduledJobFailure",
    );
  });

  it("logs the failed notification and still records the job failure", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const jobDependencies = {
      ...dependencies(),
      emailSender: new InMemoryEmailSender("SES rejected the message"),
    };
    await expect(
      runScheduledJobs("daily", jobDependencies, [
        {
          name: "failing",
          cron: "daily",
          run: async () => {
            throw new Error("job failed");
          },
        },
      ] satisfies ScheduledJob[]),
    ).rejects.toThrow();
    expect(await jobDependencies.records.findUnsummarized()).toHaveLength(1);
    expect(errorSpy).toHaveBeenCalledWith({
      status: "failed",
      reason: "SES rejected the message",
    });
    errorSpy.mockRestore();
  });
});
