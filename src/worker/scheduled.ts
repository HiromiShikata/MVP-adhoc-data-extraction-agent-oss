import type { EmailSender } from "../domain/mail/EmailSender";
import {
  notifyOperatorImmediately,
  runDailyOperatorDigest,
} from "../domain/operatorNotice/notifyOperator";
import type { OperatorErrorRecordRepository } from "../domain/operatorNotice/OperatorErrorRecordRepository";
export type ScheduledJobDependencies = {
  records: OperatorErrorRecordRepository;
  emailSender: EmailSender;
  operatorEmail: string | null;
  mailFrom: string | null;
  now: Date;
  ids?: { next(): string };
};
export type ScheduledJob = {
  name: string;
  cron: string;
  run: (deps: ScheduledJobDependencies) => Promise<void>;
};
export const scheduledJobs: ScheduledJob[] = [
  {
    name: "operatorDailyDigest",
    cron: "0 1 * * *",
    run: async (deps) => {
      const result = await runDailyOperatorDigest(deps);
      if (result.status === "failed") throw new Error(result.reason);
    },
  },
];
export const runScheduledJobs = async (
  cron: string,
  deps: ScheduledJobDependencies,
  jobs: ScheduledJob[] = scheduledJobs,
): Promise<void> => {
  const failures: Error[] = [];
  for (const job of jobs.filter((item) => item.cron === cron)) {
    try {
      await job.run(deps);
    } catch (error) {
      const detail = `${job.name}: ${error instanceof Error ? error.message : String(error)}`;
      failures.push(new Error(detail));
      const occurredAt = deps.now.toISOString();
      await deps.records.save({
        id: deps.ids?.next() ?? crypto.randomUUID(),
        occurredAt,
        category: "scheduledJobFailure",
        detail,
        summarizedAt: null,
      });
      try {
        const notificationResult = await notifyOperatorImmediately(deps, {
          category: "scheduledJobFailure",
          detail,
          occurredAt,
        });
        if (notificationResult.status === "failed")
          console.error(notificationResult);
      } catch (notificationError) {
        console.error(notificationError);
      }
    }
  }
  if (failures.length)
    throw new AggregateError(failures, "Scheduled jobs failed");
};
