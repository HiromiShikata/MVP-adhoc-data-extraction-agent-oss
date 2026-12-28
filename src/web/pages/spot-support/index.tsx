import { useCallback, useEffect, useState } from "react";
import { api, send } from "../../api";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import type { SpotRequest } from "../../types";
export const SpotSupportPage = () => {
  const [items, setItems] = useState<{ request: SpotRequest }[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SpotRequest | null>(null);
  const [resolution, setResolution] = useState("");
  const [term, setTerm] = useState("");
  const [rule, setRule] = useState("");
  const load = useCallback(
    () =>
      api<{ requests: Omit<SpotRequest, "createdAt">[] }>(
        "/spot-support-requests",
      )
        .then((r) => {
          setItems(
            r.requests.map((request) => ({
              request: {
                ...request,
                questionId: "",
                status: "open",
                createdAt: "",
              },
            })),
          );
          void Promise.all(
            r.requests.map(({ id, questionText, reason }) =>
              api<{ request: SpotRequest }>(
                `/spot-support-requests/${id}`,
              ).then(({ request }) => ({
                request: { ...request, id, questionText, reason },
              })),
            ),
          ).then(setItems);
        })
        .finally(() => setLoading(false)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  return (
    <>
      <h1>整備の依頼</h1>
      <Card>
        {loading ? (
          <div className="empty">読み込み中…</div>
        ) : items.length === 0 ? (
          <div className="empty">整備の依頼はありません</div>
        ) : (
          items.map((x) => (
            <button
              type="button"
              className="support-item"
              key={x.request.id}
              onClick={() => setSelected(x.request)}
            >
              <strong>
                {x.request.questionText ?? x.request.text ?? x.request.id}
                <span>{x.request.reason}</span>
                {x.request.createdAt && (
                  <time dateTime={x.request.createdAt}>
                    {new Intl.DateTimeFormat("ja-JP", {
                      timeZone: "Asia/Tokyo",
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(x.request.createdAt))}
                  </time>
                )}
              </strong>
            </button>
          ))
        )}
      </Card>
      {selected && (
        <Card>
          <h2>整備の依頼</h2>
          <p>{selected.questionText ?? selected.text}</p>
          <p>{selected.reason}</p>
          {selected.createdAt && (
            <time dateTime={selected.createdAt}>
              {new Intl.DateTimeFormat("ja-JP", {
                timeZone: "Asia/Tokyo",
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(selected.createdAt))}
            </time>
          )}
          <label>
            対応内容
            <textarea
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
            />
          </label>
          <label htmlFor="term">
            用語
            <Input
              id="term"
              aria-label="用語"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </label>
          <label htmlFor="rule">
            ルール
            <Input
              id="rule"
              aria-label="ルール"
              value={rule}
              onChange={(e) => setRule(e.target.value)}
            />
          </label>
          <Button
            onClick={async () => {
              await api(
                `/spot-support-requests/${selected.id}`,
                send("PATCH", {
                  resolution,
                  terms: term ? [{ name: term, definition: resolution }] : [],
                  rules: rule ? [{ description: rule }] : [],
                }),
              );
              setSelected(null);
              load();
            }}
          >
            解決
          </Button>
        </Card>
      )}
    </>
  );
};
