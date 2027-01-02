import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PasswordResetNewForm } from "./adapter/presentation/PasswordResetNewForm";
import { PasswordResetNewResult } from "./adapter/presentation/PasswordResetNewResult";
import { usePasswordResetNew } from "./adapter/repository/usePasswordResetNew";

export const PasswordResetNewPage = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const reset = usePasswordResetNew(token);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  return (
    <div className="login-page">
      <div
        className={`login-card password-reset-card${reset.state.kind === "usable" ? " password-reset-new-card" : ""}`}
      >
        <div className="login-logo">データ抽出</div>
        <h1>新しいパスワード</h1>
        {reset.state.kind === "usable" ? (
          <PasswordResetNewForm
            password={password}
            confirmation={confirmation}
            onPasswordChange={setPassword}
            onConfirmationChange={setConfirmation}
            onSubmit={() => void reset.complete(password)}
          />
        ) : reset.state.kind === "loading" ? (
          <div className="center">読み込み中…</div>
        ) : (
          <PasswordResetNewResult kind={reset.state.kind} />
        )}
      </div>
    </div>
  );
};
