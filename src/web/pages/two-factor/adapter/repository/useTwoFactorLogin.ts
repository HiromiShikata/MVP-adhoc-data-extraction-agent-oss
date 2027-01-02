import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, send } from "../../../../api";
import {
  destinationAfterLogin,
  type LoggedInUser,
  type TwoFactorChallenge,
} from "../../domain/TwoFactor";

export const useTwoFactorLogin = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const challenge =
    (location.state as { twoFactor?: TwoFactorChallenge } | null)?.twoFactor ??
    null;
  const email = (location.state as { email?: string } | null)?.email ?? "";
  const challengeToken = challenge?.challengeToken ?? null;
  const [error, setError] = useState("");

  const submit = async (code: string) => {
    if (!challengeToken) return;
    setError("");
    try {
      const response = await api<{ user: LoggedInUser | null }>(
        "/auth/two-factor/verify",
        send("POST", { challengeToken, code }),
      );
      navigate(destinationAfterLogin(response.user));
    } catch {
      setError("確認コードが正しくありません");
    }
  };

  return { challenge, email, error, submit };
};
