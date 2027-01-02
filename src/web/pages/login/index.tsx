import { useEffect, useState } from "react";
import { api } from "../../api";
import { LoginForm } from "./adapter/presentation/LoginForm";
import { useLogin } from "./adapter/repository/useLogin";
export const LoginPage = () => {
  const login = useLogin();
  const [passwordResetEnabled, setPasswordResetEnabled] = useState(false);
  useEffect(() => {
    api<{ passwordResetEnabled: boolean }>("/config")
      .then((config) => setPasswordResetEnabled(config.passwordResetEnabled))
      .catch(() => setPasswordResetEnabled(false));
  }, []);
  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo">データ抽出</div>
        <h1>ログイン</h1>
        <LoginForm
          error={login.error}
          onSubmit={login.submit}
          passwordResetEnabled={passwordResetEnabled}
        />
      </div>
    </div>
  );
};
