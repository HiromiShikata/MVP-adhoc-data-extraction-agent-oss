import { useCallback, useEffect, useState } from "react";
import { api, send } from "../../api";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { Input } from "../../components/ui/input";
import type { Rule, Term } from "../../types";
export const RulesPage = () => {
  const [terms, setTerms] = useState<Term[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [name, setName] = useState("");
  const [definition, setDefinition] = useState("");
  const [description, setDescription] = useState("");
  const load = useCallback(
    () =>
      Promise.all([
        api<{ terms: Term[] }>("/terms"),
        api<{ rules: Rule[] }>("/rules"),
      ]).then(([t, r]) => {
        setTerms(t.terms);
        setRules(r.rules);
      }),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  return (
    <>
      <h1>ルールと用語</h1>
      <div className="two-col">
        <Card>
          <h2>用語</h2>
          {terms.map((t) => (
            <p key={t.id}>
              <b>{t.name}</b> {t.definition}
            </p>
          ))}
          <Input
            aria-label="用語名"
            placeholder="用語名"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            aria-label="定義"
            placeholder="定義"
            value={definition}
            onChange={(e) => setDefinition(e.target.value)}
          />
          <Button
            onClick={async () => {
              await api("/terms", send("POST", { name, definition }));
              setName("");
              setDefinition("");
              load();
            }}
          >
            追加
          </Button>
        </Card>
        <Card>
          <h2>ルール</h2>
          {rules.map((r) => (
            <p key={r.id}>{r.description}</p>
          ))}
          <Input
            id="rule"
            aria-label="ルール"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Button
            onClick={async () => {
              await api("/rules", send("POST", { description }));
              setDescription("");
              load();
            }}
          >
            追加
          </Button>
        </Card>
      </div>
    </>
  );
};
