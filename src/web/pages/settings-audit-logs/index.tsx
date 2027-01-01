import { useState } from "react";
import type { AuditLogQuery } from "../../../domain/audit/auditLogQuery";
import { Card } from "../../components/ui/card";
import { AuditLogFilterForm } from "./adapter/presentation/AuditLogFilterForm";
import { AuditLogPager } from "./adapter/presentation/AuditLogPager";
import { AuditLogTable } from "./adapter/presentation/AuditLogTable";
import {
  auditLogFormValuesToQuery,
  defaultAuditLogPeriod,
} from "./adapter/presentation/auditLogPage";
import { useAuditLogs } from "./adapter/repository/useAuditLogs";

const auditLogPageLimit = 50;

export const AuditLogsPage = () => {
  const [query, setQuery] = useState<AuditLogQuery>(() => ({
    ...defaultAuditLogPeriod(new Date()),
    action: null,
    limit: auditLogPageLimit,
    offset: 0,
  }));
  const result = useAuditLogs(query);
  return (
    <section>
      <h1>監査ログ</h1>
      <Card>
        <AuditLogFilterForm
          from={query.from}
          to={query.to}
          action={query.action}
          onSubmit={(values) => {
            setQuery(
              auditLogFormValuesToQuery(values, { limit: auditLogPageLimit }),
            );
          }}
        />
      </Card>
      {result.error && <p className="error">{result.error}</p>}
      {result.loading ? (
        <p>読み込み中…</p>
      ) : (
        <Card>
          <AuditLogTable items={result.logs} />
          <AuditLogPager
            offset={result.offset}
            limit={result.limit}
            total={result.total}
            count={result.logs.length}
            onMove={(offset) => {
              setQuery((current) => ({ ...current, offset }));
            }}
          />
        </Card>
      )}
    </section>
  );
};
