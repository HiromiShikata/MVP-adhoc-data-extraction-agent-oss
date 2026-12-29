export const auditLogTargetType = (detail: string): string | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(detail);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const targetType = (parsed as { targetType?: unknown }).targetType;
  return typeof targetType === "string" ? targetType : null;
};

const auditLogTargetLabels: Record<string, string> = {
  data_source: "データ源",
  invitation: "招待",
  role: "ロール",
  rule: "ルール",
  session: "ログイン",
  source: "データ源",
  spot_support_request: "整備の依頼",
  tenant: "テナント",
  term: "用語",
  user: "ユーザー",
};

export const auditLogTargetLabel = (targetType: string | null): string =>
  targetType === null ? "—" : (auditLogTargetLabels[targetType] ?? targetType);

export const auditLogOccurredAtLabel = (occurredAt: string): string => {
  const date = new Date(occurredAt);
  if (Number.isNaN(date.getTime())) return occurredAt;
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
};

export type AuditLogActionSegment = { start: number; text: string };

export const auditLogActionSegments = (
  action: string,
): AuditLogActionSegment[] => {
  const parts = action.split(/(?<=\.)/);
  let start = 0;
  return parts.map((text) => {
    const segment = { start, text };
    start += text.length;
    return segment;
  });
};
