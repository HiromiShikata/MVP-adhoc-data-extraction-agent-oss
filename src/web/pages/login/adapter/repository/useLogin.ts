import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, send } from "../../../../api";
import {
  destinationAfterLogin,
  type LoggedInUser,
  type TwoFactorChallenge,
} from "../../../two-factor/domain/TwoFactor";
import type { LoginForm } from "../../domain/Login";

export const useLogin = () => {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const submit = async (form: LoginForm) => {
    try {
      const response = await api<{
        user: LoggedInUser | null;
        twoFactor?: TwoFactorChallenge;
      }>("/auth/login", send("POST", form));
      if (response.twoFactor) {
        navigate("/login/two-factor", {
          state: { twoFactor: response.twoFactor, email: form.email },
        });
        return;
      }
      if (!response.user) throw new Error("login response has no user");
      navigate(destinationAfterLogin(response.user));
    } catch {
      setError("ログインできません");
    }
  };
  return { error, submit };
};
