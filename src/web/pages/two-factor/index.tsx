import { Navigate } from "react-router-dom";
import { TwoFactorChallengeForm } from "./adapter/presentation/TwoFactorChallengeForm";
import { useTwoFactorLogin } from "./adapter/repository/useTwoFactorLogin";

export const TwoFactorLoginPage = () => {
  const twoFactor = useTwoFactorLogin();
  if (!twoFactor.challenge) return <Navigate to="/login" replace />;
  return (
    <div className="login-page">
      <TwoFactorChallengeForm
        email={twoFactor.email}
        error={twoFactor.error}
        onSubmit={twoFactor.submit}
      />
    </div>
  );
};
