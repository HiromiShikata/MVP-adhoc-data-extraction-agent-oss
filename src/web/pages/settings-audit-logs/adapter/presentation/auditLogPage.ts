import type { AuditLogQuery } from "../../../../../domain/audit/auditLogQuery";

export type AuditLogPageSummary = {
  first: number;
  last: number;
  hasPrevious: boolean;
  hasNext: boolean;
};

export type AuditLogFormValues = {
  from: string;
  to: string;
  action: string;
};

const auditLogFetchFailureMessage = "監査ログを取得できませんでした";

export const auditLogPageSummary = (page: {
  offset: number;
  limit: number;
  total: number;
  count: number;
}): AuditLogPageSummary => ({
  first: page.count > 0 ? page.offset + 1 : 0,
  last: page.count > 0 ? page.offset + page.count : 0,
  hasPrevious: page.offset > 0,
  hasNext: page.offset + page.limit < page.total,
});

const formDateTimeToIsoInstant = (value: string): string | null =>
  value ? new Date(value).toISOString() : null;

export const auditLogFormValuesToQuery = (
  values: AuditLogFormValues,
  paging: { limit: number },
): AuditLogQuery => ({
  from: formDateTimeToIsoInstant(values.from),
  to: formDateTimeToIsoInstant(values.to),
  action: values.action || null,
  limit: paging.limit,
  offset: 0,
});

export const auditLogFetchErrorMessage = (cause: unknown): string =>
  cause instanceof Error ? cause.message : auditLogFetchFailureMessage;

const localDateTimeInstant = (
  year: number,
  monthIndex: number,
  day: number,
  hour: number,
  minute: number,
): string => new Date(year, monthIndex, day, hour, minute).toISOString();

export const defaultAuditLogPeriod = (
  now: Date,
): { from: string; to: string } => ({
  from: localDateTimeInstant(now.getFullYear(), now.getMonth(), 1, 0, 0),
  to: localDateTimeInstant(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
  ),
});
