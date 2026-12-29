import { useState } from "react";
import { auditLogActionCodes } from "../../../../../domain/audit/auditLogQuery";
import { Button } from "../../../../components/ui/button";
import type { AuditLogFormValues } from "./auditLogPage";

const localDateTimeValue = (value: string | null) => {
  if (!value) return "";
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const AuditLogFilterForm = ({
  from,
  to,
  action,
  onSubmit,
}: {
  from: string | null;
  to: string | null;
  action: string | null;
  onSubmit: (values: AuditLogFormValues) => void;
}) => {
  const [fromValue, setFromValue] = useState(() => localDateTimeValue(from));
  const [toValue, setToValue] = useState(() => localDateTimeValue(to));
  const [actionValue, setActionValue] = useState(action ?? "");
  return (
    <form
      className="audit-filter"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ from: fromValue, to: toValue, action: actionValue });
      }}
    >
      <label htmlFor="audit-log-from">
        開始
        <input
          id="audit-log-from"
          type="datetime-local"
          value={fromValue}
          onChange={(event) => setFromValue(event.target.value)}
        />
      </label>
      <label htmlFor="audit-log-to">
        終了
        <input
          id="audit-log-to"
          type="datetime-local"
          value={toValue}
          onChange={(event) => setToValue(event.target.value)}
        />
      </label>
      <label htmlFor="audit-log-action">
        操作
        <select
          id="audit-log-action"
          value={actionValue}
          onChange={(event) => setActionValue(event.target.value)}
        >
          <option value="">すべて</option>
          {auditLogActionCodes.map((actionCode) => (
            <option key={actionCode} value={actionCode}>
              {actionCode}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit">検索</Button>
    </form>
  );
};
