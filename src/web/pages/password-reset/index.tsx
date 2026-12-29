import { useState } from "react";
import { PasswordResetRequestComplete } from "./adapter/presentation/PasswordResetRequestComplete";
import { PasswordResetRequestForm } from "./adapter/presentation/PasswordResetRequestForm";
import { usePasswordResetRequest } from "./adapter/repository/usePasswordResetRequest";

export const PasswordResetPage = () => {
  const request = usePasswordResetRequest();
  const [email, setEmail] = useState("");
  if (request.enabled === null)
    return <div className="center">読み込み中…</div>;
  if (!request.enabled)
    return (
      <div className="center">
        <h1>ページが見つかりません</h1>
      </div>
    );
  return (
    <div className="login-page">
      <div className="login-card password-reset-card password-reset-request-card">
        <div className="login-logo">データ抽出</div>
        <h1>パスワードの再設定</h1>
        {request.submitted ? (
          <PasswordResetRequestComplete />
        ) : (
          <>
            {request.failed && (
              <p className="error">
                再設定のメールを送れませんでした。時間をおいてもう一度お試しください。
              </p>
            )}
            <PasswordResetRequestForm
              email={email}
              onEmailChange={setEmail}
              onSubmit={() => void request.submit({ email })}
            />
          </>
        )}
      </div>
    </div>
  );
};
