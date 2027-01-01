export const auditLogActionCodes = [
  "admin.tenant.create",
  "admin.tenant.enter",
  "admin.tenant.owner.create",
  "admin.tenant.update",
  "auth.login.failure",
  "auth.login.success",
  "auth.logout",
  "invitation.accept",
  "invitation.create",
  "question.answer",
  "role.create",
  "role.update",
  "rule.create",
  "rule.update",
  "source.create",
  "source.import",
  "source.update",
  "source.view",
  "spot-support.update",
  "sso.login.failure",
  "sso.login.success",
  "tenant.settings.update",
  "tenant.sso.update",
  "term.create",
  "term.update",
  "user.create",
  "user.update",
] as const;

export type AuditLogActionCode = (typeof auditLogActionCodes)[number];

export type AuditLogQuery = {
  from: string | null;
  to: string | null;
  action: string | null;
  limit: number;
  offset: number;
};

export type AuditLogInvalidReason =
  | "FROM_NOT_ISO_INSTANT"
  | "TO_NOT_ISO_INSTANT"
  | "FROM_AFTER_TO"
  | "LIMIT_OUT_OF_RANGE"
  | "OFFSET_NEGATIVE";

export type AuditLogQueryResult =
  | { kind: "ok"; path: string }
  | { kind: "invalid"; reason: AuditLogInvalidReason };

const isoInstantPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

const auditLogLimitMax = 200;

export const auditLogQueryPath = (
  query: AuditLogQuery,
): AuditLogQueryResult => {
  if (query.from && !isoInstantPattern.test(query.from)) {
    return { kind: "invalid", reason: "FROM_NOT_ISO_INSTANT" };
  }
  if (query.to && !isoInstantPattern.test(query.to)) {
    return { kind: "invalid", reason: "TO_NOT_ISO_INSTANT" };
  }
  if (query.from && query.to && Date.parse(query.from) > Date.parse(query.to)) {
    return { kind: "invalid", reason: "FROM_AFTER_TO" };
  }
  if (
    !Number.isInteger(query.limit) ||
    query.limit < 1 ||
    query.limit > auditLogLimitMax
  ) {
    return { kind: "invalid", reason: "LIMIT_OUT_OF_RANGE" };
  }
  if (!Number.isInteger(query.offset) || query.offset < 0) {
    return { kind: "invalid", reason: "OFFSET_NEGATIVE" };
  }
  const parameters = [
    ...(["from", "to", "action"] as const)
      .filter((key) => query[key])
      .map((key) => `${key}=${encodeURIComponent(query[key] as string)}`),
    `limit=${query.limit}`,
    `offset=${query.offset}`,
  ];
  return {
    kind: "ok",
    path: `/audit-logs?${parameters.join("&")}`,
  };
};

export const auditLogNextOffset = (page: {
  offset: number;
  limit: number;
  total: number;
}): number | null => {
  const nextOffset = page.offset + page.limit;
  return nextOffset < page.total ? nextOffset : null;
};
