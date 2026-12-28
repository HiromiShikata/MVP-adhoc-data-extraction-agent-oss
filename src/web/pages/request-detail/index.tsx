import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../../api";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import type { QuestionDetail } from "../../types";

const statusLabels: Record<string, string> = {
  answered: "回答済み",
  pending: "整備中",
  escalated: "整備中",
};
const columnLabels: Record<string, string> = {
  store_name: "店舗",
  address: "住所",
  monthly_fee: "月額料金（税込）",
};
const formatJst = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(date)} JST`;
};
const definitionsOf = (value: string[] | string) => {
  if (Array.isArray(value)) return value;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [value];
  } catch {
    return [value];
  }
};
const cellValue = (
  column: string,
  value: string | number | null | undefined,
) =>
  column === "monthly_fee" && value !== null && value !== ""
    ? `${Number(value).toLocaleString("ja-JP")} 円`
    : value;
export const RequestDetailPage = () => {
  const { requestId } = useParams();
  const [data, setData] = useState<QuestionDetail | null>(null);
  useEffect(() => {
    api<QuestionDetail>(`/questions/${requestId}`).then(setData);
  }, [requestId]);
  if (!data) return <p>読み込み中…</p>;
  const a = data.answer;
  return (
    <>
      <div className="page-heading">
        <h1>依頼の詳細</h1>
        {a && (
          <Button
            onClick={() => {
              window.location.href = `/api/questions/${requestId}/csv`;
            }}
          >
            CSVダウンロード
          </Button>
        )}
      </div>
      <Card>
        <div className="status-row">
          <span>{data.question.text}</span>
          <b className="badge">
            {statusLabels[data.question.status] ?? "整備中"}
          </b>
        </div>
        {a ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {a.columns.map((c: string) => (
                      <th key={c}>{columnLabels[c] ?? c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {a.rows.map((row, i) => (
                    <tr key={String(row.row_key ?? row.store_name ?? i)}>
                      {a.columns.map((column) => (
                        <td key={column}>{cellValue(column, row[column])}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h2>使った定義</h2>
            <ul>
              {definitionsOf(a.definitions).map((definition) => (
                <li key={definition}>{definition}</li>
              ))}
            </ul>
            <h2>実行したクエリ</h2>
            <pre className="query-text">{a.sqlText}</pre>
            {a.citations?.length > 0 && (
              <>
                <h2>出典の取り込みの回</h2>
                <ul>
                  {a.citations.map((citation) => (
                    <li key={citation.importId}>
                      {citation.dataSourceName} /{" "}
                      {formatJst(citation.executedAt)}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        ) : (
          <div className="empty">結果はありません</div>
        )}
      </Card>
    </>
  );
};
