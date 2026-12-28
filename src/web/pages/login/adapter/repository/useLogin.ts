import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, send } from "../../../../api";
import type { LoginForm } from "../../domain/Login";
export const useLogin = () => {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const submit = async (form: LoginForm) => {
    try {
      const response = await api<{
        user: { isSuperAdmin: boolean; tenantId: string | null };
      }>("/auth/login", send("POST", form));
      navigate(
        response.user.isSuperAdmin && !response.user.tenantId
          ? "/admin/tenants"
          : "/requests",
      );
    } catch {
      setError("ログインできません");
    }
  };
  return { error, submit };
};
