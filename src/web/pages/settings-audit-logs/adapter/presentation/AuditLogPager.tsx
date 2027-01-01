import { Button } from "../../../../components/ui/button";
import { auditLogPageSummary } from "./auditLogPage";

export const AuditLogPager = ({
  offset,
  limit,
  total,
  count,
  onMove,
}: {
  offset: number;
  limit: number;
  total: number;
  count: number;
  onMove: (offset: number) => void;
}) => {
  const summary = auditLogPageSummary({ offset, limit, total, count });
  return (
    <nav className="audit-pager">
      <Button
        type="button"
        variant="outline"
        disabled={!summary.hasPrevious}
        onClick={() => onMove(Math.max(0, offset - limit))}
      >
        前へ
      </Button>
      <span>
        {summary.first}–{summary.last} 件 / 全 {total} 件
      </span>
      <Button
        type="button"
        variant="outline"
        disabled={!summary.hasNext}
        onClick={() => onMove(offset + limit)}
      >
        次へ
      </Button>
    </nav>
  );
};
