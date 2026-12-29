import { useEffect, useState } from "react";
import { api, send } from "../../api";

export type TenantExportItem = {
  id: string;
  status: "creating" | "completed";
  createdAt: string;
  expiresAt: string;
};

const two = (value: number) => String(value).padStart(2, "0");
const localDateTime = (iso: string) => {
  const date = new Date(iso);
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
};
const localDate = (iso: string) => localDateTime(iso).slice(0, 10);
const statusLabel = { creating: "作成中", completed: "完了" } as const;

export const TenantExportView = ({
  exports,
  error,
  creating = false,
  onCreate,
}: {
  exports: readonly TenantExportItem[];
  error?: string;
  creating?: boolean;
  onCreate?: () => void;
}) => (
  <section>
    <div className="page-heading">
      <h1>データのエクスポート</h1>
      <button
        className="button"
        type="button"
        disabled={creating}
        onClick={onCreate}
      >
        エクスポートを作成
      </button>
    </div>
    {error ? (
      <p role="alert" className="error">
        {error}
      </p>
    ) : null}
    <div className="table-wrap">
      <table className="export-table">
        <thead>
          <tr>
            <th>作成日時</th>
            <th>範囲</th>
            <th>状態</th>
            <th>削除日</th>
            <th aria-label="操作" />
          </tr>
        </thead>
        <tbody>
          {exports.map((item) => (
            <tr key={item.id}>
              <td>{localDateTime(item.createdAt)}</td>
              <td>全データ</td>
              <td>
                <span className={`export-status export-status-${item.status}`}>
                  {statusLabel[item.status]}
                </span>
              </td>
              <td>{localDate(item.expiresAt)}</td>
              <td>
                {item.status === "completed" ? (
                  <a
                    className="button"
                    href={`/api/tenant-exports/${item.id}/file`}
                  >
                    取得
                  </a>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </section>
);

export const TenantExportPage = () => {
  const [exports, setExports] = useState<TenantExportItem[]>([]);
  const [error, setError] = useState<string>();
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    api<{ exports: TenantExportItem[] }>("/tenant-exports")
      .then((result) => setExports(result.exports))
      .catch(() => setError("エクスポート一覧を読み込めませんでした。"));
  }, []);
  const create = () => {
    setCreating(true);
    setError(undefined);
    api<{ export: TenantExportItem }>("/tenant-exports", send("POST", {}))
      .then((result) => setExports((current) => [result.export, ...current]))
      .catch(() => setError("エクスポートを作成できませんでした。"))
      .finally(() => setCreating(false));
  };
  return (
    <TenantExportView
      exports={exports}
      error={error}
      creating={creating}
      onCreate={create}
    />
  );
};
