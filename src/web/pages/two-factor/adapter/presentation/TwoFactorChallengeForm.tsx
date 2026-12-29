import { useState } from "react";
import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";

type TwoFactorChallengeFormProps = {
  email: string;
  error: string;
  onSubmit: (code: string) => void;
};

export const TwoFactorChallengeForm = ({
  email,
  error,
  onSubmit,
}: TwoFactorChallengeFormProps) => {
  const [code, setCode] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);
  return (
    <div className="login-card two-factor-challenge-card">
      <p className="login-logo">データ抽出</p>
      <h1>確認コード</h1>
      <div className="account-box">
        <strong>アカウント</strong>
        <span>{email}</span>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(code);
        }}
      >
        <label htmlFor="two-factor-code">
          {recoveryMode ? "リカバリーコード" : "確認コード（6 桁）"}
          <Input
            id="two-factor-code"
            aria-label={
              recoveryMode ? "リカバリーコード" : "確認コード（6 桁）"
            }
            autoComplete="one-time-code"
            required
            value={code}
            className="two-factor-field"
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        {error && <p className="error">{error}</p>}
        <Button className="w-full two-factor-submit" type="submit">
          確認
        </Button>
      </form>
      <div className="two-factor-challenge-links">
        <button
          className="link-button"
          type="button"
          onClick={() => {
            setRecoveryMode(!recoveryMode);
            setCode("");
          }}
        >
          {recoveryMode ? "認証アプリのコードを使う" : "リカバリーコードを使う"}
        </button>
        <a href="/login">ログインに戻る</a>
      </div>
    </div>
  );
};
