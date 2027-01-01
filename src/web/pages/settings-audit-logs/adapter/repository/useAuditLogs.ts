import { useEffect, useState } from "react";
import type { AuditLogQuery } from "../../../../../domain/audit/auditLogQuery";
import { api } from "../../../../api";
import {
  type AuditLogPage,
  type AuditLogResponse,
  emptyAuditLogPage,
  loadAuditLogPage,
} from "./auditLogLoad";

export const useAuditLogs = (query: AuditLogQuery) => {
  const [page, setPage] = useState<AuditLogPage>(() =>
    emptyAuditLogPage(query),
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadAuditLogPage(
      query,
      (path) => api<AuditLogResponse>(path),
      () => cancelled,
    ).then((result) => {
      if (result.kind === "cancelled") return;
      setPage(result.page);
      setError(result.kind === "loaded" ? null : result.error);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [query]);
  return {
    logs: page.logs,
    total: page.total,
    limit: page.limit,
    offset: page.offset,
    error,
    loading,
  };
};
