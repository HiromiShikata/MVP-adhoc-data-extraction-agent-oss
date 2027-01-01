import { LegalDocumentLinks } from "../legal-documents/adapter/presentation/LegalDocumentLinks";
import { LoginForm } from "./adapter/presentation/LoginForm";
import { useLogin } from "./adapter/repository/useLogin";
export const LoginPage = () => {
  const login = useLogin();
  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo">データ抽出</div>
        <h1>ログイン</h1>
        <LoginForm error={login.error} onSubmit={login.submit} />
        <LegalDocumentLinks />
      </div>
    </div>
  );
};
