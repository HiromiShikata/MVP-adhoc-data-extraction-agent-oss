import type { EmailSender, EmailSendResult } from "../mail/EmailSender";
import type { OperatorErrorRecordRepository } from "./OperatorErrorRecordRepository";
import type { OperatorNoticeCategory } from "./operatorNotice";
export const notifyOperatorImmediately = async (
  deps: {
    emailSender: EmailSender;
    operatorEmail: string | null;
    mailFrom: string | null;
  },
  input: {
    category: OperatorNoticeCategory;
    detail: string;
    occurredAt: string;
  },
): Promise<EmailSendResult> => {
  if (!deps.operatorEmail)
    return { status: "failed", reason: "Missing OPERATOR_EMAIL" };
  if (!deps.mailFrom) return { status: "failed", reason: "Missing MAIL_FROM" };
  return deps.emailSender.send({
    from: deps.mailFrom,
    to: deps.operatorEmail,
    subject: `[データ抽出] ${input.category}`,
    textBody: `category: ${input.category}\noccurredAt: ${input.occurredAt}\ndetail: ${input.detail}`,
  });
};
export const runDailyOperatorDigest = async (deps: {
  records: OperatorErrorRecordRepository;
  emailSender: EmailSender;
  operatorEmail: string | null;
  mailFrom: string | null;
  now: Date;
}): Promise<
  | { status: "noRecords" }
  | { status: "sent"; recordCount: number }
  | { status: "failed"; reason: string }
> => {
  const records = (await deps.records.findUnsummarized()).filter(
    (record) => record.category === "clientError",
  );
  if (records.length === 0) return { status: "noRecords" };
  if (!deps.operatorEmail)
    return { status: "failed", reason: "Missing OPERATOR_EMAIL" };
  if (!deps.mailFrom) return { status: "failed", reason: "Missing MAIL_FROM" };
  const counts = new Map<string, number>();
  for (const record of records)
    counts.set(record.detail, (counts.get(record.detail) ?? 0) + 1);
  const textBody = [...counts]
    .map(([detail, count]) => `${count}: ${detail}`)
    .join("\n");
  const result = await deps.emailSender.send({
    from: deps.mailFrom,
    to: deps.operatorEmail,
    subject: "[データ抽出] daily client error digest",
    textBody,
  });
  if (result.status === "failed") return result;
  await deps.records.markSummarized(
    records.map((record) => record.id),
    deps.now.toISOString(),
  );
  return { status: "sent", recordCount: records.length };
};
