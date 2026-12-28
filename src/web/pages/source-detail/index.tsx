import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../../api";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import type { SourceDetail } from "../../types";

const columnLabels: Record<string, string> = {
  store_name: "店舗",
  telephone: "電話番号",
  postal_code: "郵便番号",
  prefecture: "都道府県",
  city: "市区町村",
  street_address: "住所",
  monthly_fee: "月額料金（税込）",
  source_url: "出典URL",
};
const orderedColumns = [
  "store_name",
  "street_address",
  "monthly_fee",
  "telephone",
  "postal_code",
  "prefecture",
  "city",
  "source_url",
];
const formatJst = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(date)} JST`;
};
const cellValue = (
  column: string,
  value: string | number | null | undefined,
) =>
  column === "monthly_fee" && value !== null && value !== ""
    ? `${Number(value).toLocaleString("ja-JP")} 円`
    : value;
export const SourceDetailPage = () => {
  const { sourceId } = useParams();
  const [data, setData] = useState<SourceDetail | null>(null);
  const [importing, setImporting] = useState(false);
  const load = useCallback(
    () => api<SourceDetail>(`/sources/${sourceId}`).then(setData),
    [sourceId],
  );
  useEffect(() => {
    load();
  }, [load]);
  if (!data) return <p>読み込み中…</p>;
  const rows = data.rows ?? [];
  const firstRow = rows[0];
  const columns = [
    ...orderedColumns,
    ...(firstRow
      ? Object.keys(firstRow).filter(
          (column) => !orderedColumns.includes(column),
        )
      : []),
  ];
  return (
    <>
      <div className="page-heading">
        <h1>{data.source.name}</h1>
        <Button
          onClick={async () => {
            setImporting(true);
            try {
              await api(`/sources/${sourceId}/imports`, { method: "POST" });
              await load();
            } finally {
              setImporting(false);
            }
          }}
          disabled={importing}
        >
          {importing ? "取り込み中…" : "取り込み"}
        </Button>
      </div>
      <Card>
        <h2>取り込み履歴</h2>
        {data.imports?.map((i) => (
          <p key={i.id}>
            {formatJst(i.executedAt)} / {i.rowCount}件
          </p>
        ))}
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c}>{columnLabels[c] ?? c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={String(r.row_key ?? r.store_name ?? JSON.stringify(r))}
                >
                  {columns.map((c) => (
                    <td key={c}>{cellValue(c, r[c])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
};
