import { Fragment } from "react";
import {
  auditLogActionSegments,
  auditLogOccurredAtLabel,
  auditLogTargetLabel,
  auditLogTargetType,
} from "./auditLogDetail";

export type AuditLogTableItem = {
  id: string;
  userId: string | null;
  action: string;
  detail: string;
  occurredAt: string;
  userName?: string | null;
};

export const AuditLogTable = ({ items }: { items: AuditLogTableItem[] }) => (
  <div className="table-wrap">
    <table className="audit-log-table">
      <thead>
        <tr>
          <th>日時</th>
          <th>利用者</th>
          <th>操作</th>
          <th>対象</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id}>
            <td>{auditLogOccurredAtLabel(item.occurredAt)}</td>
            <td>{item.userName ?? item.userId ?? "—"}</td>
            <td className="audit-log-action">
              {auditLogActionSegments(item.action).map((segment) => (
                <Fragment key={segment.start}>
                  {segment.start > 0 && <wbr />}
                  {segment.text}
                </Fragment>
              ))}
            </td>
            <td>{auditLogTargetLabel(auditLogTargetType(item.detail))}</td>
          </tr>
        ))}
      </tbody>
    </table>
    {items.length === 0 && <div className="empty">監査ログはありません</div>}
  </div>
);
