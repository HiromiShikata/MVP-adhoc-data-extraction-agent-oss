export type AuditLogRecord = {
  id?: string;
  tenantId: string | null;
  userId: string | null;
  action: string;
  detail: string;
  occurredAt: string;
};

export type AuditLogListFilters = {
  from: string | null;
  to: string | null;
  actions: string[];
  limit: number;
  offset: number;
};

export type AuditLogListResult = {
  records: (AuditLogRecord & { id: string; userName?: string | null })[];
  total: number;
};

export interface AuditLogRepository {
  save(entry: AuditLogRecord): Promise<void>;
  listByTenant(
    tenantId: string,
    filters: AuditLogListFilters,
  ): Promise<AuditLogListResult>;
}
