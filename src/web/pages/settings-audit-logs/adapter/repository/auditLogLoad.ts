import {
  type AuditLogInvalidReason,
  type AuditLogQuery,
  auditLogQueryPath,
} from "../../../../../domain/audit/auditLogQuery";
import { auditLogFetchErrorMessage } from "../presentation/auditLogPage";

export type AuditLogItem = {
  id: string;
  tenantId: string | null;
  userId: string | null;
  action: string;
  detail: string;
  occurredAt: string;
  userName?: string | null;
};

export type AuditLogResponse = {
  logs: AuditLogItem[];
  limit: number;
  offset: number;
  total: number;
};

export type AuditLogPage = {
  logs: AuditLogItem[];
  limit: number;
  offset: number;
  total: number;
};

export type AuditLogLoadResult =
  | { kind: "loaded"; page: AuditLogPage }
  | { kind: "invalid"; page: AuditLogPage; error: string }
  | { kind: "failed"; page: AuditLogPage; error: string }
  | { kind: "cancelled" };

const invalidReasonMessage: Record<AuditLogInvalidReason, string> = {
  FROM_NOT_ISO_INSTANT: "開始日時の形式が不正です",
  TO_NOT_ISO_INSTANT: "終了日時の形式が不正です",
  FROM_AFTER_TO: "開始日時は終了日時以前にしてください",
  LIMIT_OUT_OF_RANGE: "表示件数は1から200の範囲で指定してください",
  OFFSET_NEGATIVE: "表示位置は0以上で指定してください",
};

export const emptyAuditLogPage = (query: AuditLogQuery): AuditLogPage => ({
  logs: [],
  limit: query.limit,
  offset: query.offset,
  total: 0,
});

export const loadAuditLogPage = async (
  query: AuditLogQuery,
  fetchPage: (path: string) => Promise<AuditLogResponse>,
  isCancelled: () => boolean,
): Promise<AuditLogLoadResult> => {
  const result = auditLogQueryPath(query);
  if (result.kind === "invalid")
    return {
      kind: "invalid",
      page: emptyAuditLogPage(query),
      error: invalidReasonMessage[result.reason],
    };
  try {
    const response = await fetchPage(result.path);
    if (isCancelled()) return { kind: "cancelled" };
    return {
      kind: "loaded",
      page: {
        logs: response.logs,
        limit: response.limit,
        offset: response.offset,
        total: response.total,
      },
    };
  } catch (cause: unknown) {
    if (isCancelled()) return { kind: "cancelled" };
    return {
      kind: "failed",
      page: emptyAuditLogPage(query),
      error: auditLogFetchErrorMessage(cause),
    };
  }
};
