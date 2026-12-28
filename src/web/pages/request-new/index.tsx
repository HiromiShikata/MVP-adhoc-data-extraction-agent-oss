import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, send } from "../../api";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
export const NewRequestPage = () => {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const navigate = useNavigate();
  return (
    <>
      <h1>新規依頼</h1>
      <Card>
        <label htmlFor="request-text">
          依頼内容
          <textarea
            id="request-text"
            aria-label="依頼内容"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <Button
          onClick={async () => {
            try {
              const r = await api<{ question: { id: string } }>(
                "/questions",
                send("POST", { text }),
              );
              navigate(`/requests/${r.question.id}`);
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          依頼
        </Button>
      </Card>
    </>
  );
};
