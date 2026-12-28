import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, send } from "../../api";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Modal } from "../../components/ui/dialog";
import { Input } from "../../components/ui/input";
import type { DataSourceSummary } from "../../types";
export const SourcesPage = () => {
  const [items, setItems] = useState<DataSourceSummary[]>([]);
  const [modal, setModal] = useState(false);
  const [name, setName] = useState("");
  const [urls, setUrls] = useState("");
  const navigate = useNavigate();
  const load = useCallback(
    () =>
      api<{ sources: DataSourceSummary[] }>("/sources").then((r) =>
        setItems(r.sources),
      ),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  return (
    <>
      <div className="page-heading">
        <h1>データ源</h1>
        {!modal && (
          <Button onClick={() => setModal(true)}>データ源を登録</Button>
        )}
      </div>
      <Card>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>名前</th>
                <th>URL</th>
                <th>状態</th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link to={`/sources/${s.id}`}>{s.name}</Link>
                  </td>
                  <td>{s.urls?.length ?? 1}件</td>
                  <td>{s.stopped ? "停止" : "有効"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {items.length === 0 && (
          <div className="empty">データ源はまだありません</div>
        )}
      </Card>
      {modal && (
        <Modal onClose={() => setModal(false)}>
          <h2>データ源を登録</h2>
          <label htmlFor="name">
            名前
            <Input
              id="name"
              aria-label="名前"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label htmlFor="urls">
            URL
            <textarea
              id="urls"
              aria-label="URL"
              value={urls}
              onChange={(e) => setUrls(e.target.value)}
            />
          </label>
          <Button
            onClick={async () => {
              const result = await api<{ source: DataSourceSummary }>(
                "/sources",
                send("POST", { name, urls: urls.split("\n").filter(Boolean) }),
              );
              setModal(false);
              load();
              navigate(`/sources/${result.source.id}`);
            }}
          >
            登録
          </Button>
        </Modal>
      )}
    </>
  );
};
