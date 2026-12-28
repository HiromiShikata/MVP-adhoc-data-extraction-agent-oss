import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api";
import { Card } from "../../components/ui/card";
import type { QuestionSummary } from "../../types";

const statusLabels: Record<string, string> = {
  answered: "回答済み",
  pending: "整備中",
  escalated: "整備中",
};
export const RequestsPage = () => {
  const [items, setItems] = useState<QuestionSummary[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ questions: QuestionSummary[] }>("/questions")
      .then((r) => setItems(r.questions))
      .catch((e) => setError(e.message));
  }, []);
  return (
    <>
      <div className="page-heading">
        <h1>依頼一覧</h1>
        <Link className="button" to="/requests/new">
          新規依頼
        </Link>
      </div>
      <Card>
        {error ? (
          <p className="error">{error}</p>
        ) : items.length === 0 ? (
          <div className="empty">依頼はまだありません</div>
        ) : (
          <div className="request-list">
            {items.map((i) => (
              <Link key={i.id} to={`/requests/${i.id}`}>
                <span>{i.text}</span>
                <em>{statusLabels[i.status] ?? "整備中"}</em>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </>
  );
};
