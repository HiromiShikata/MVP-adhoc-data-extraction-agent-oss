import { useEffect, useState } from "react";
import { ApiError, api, send } from "../../../../api";
import type { PasswordResetNewState } from "../../domain/PasswordResetNew";

export const usePasswordResetNew = (token: string | null) => {
  const [state, setState] = useState<PasswordResetNewState>({
    kind: "loading",
  });
  useEffect(() => {
    if (!token) {
      setState({ kind: "invalid" });
      return;
    }
    api("/password-resets/check", send("POST", { token }))
      .then(() => setState({ kind: "usable" }))
      .catch((error: unknown) => {
        const code = error instanceof ApiError ? error.errorCode : null;
        setState({
          kind:
            code === "PASSWORD_RESET_EXPIRED"
              ? "expired"
              : code === "PASSWORD_RESET_USED"
                ? "used"
                : "invalid",
        });
      });
  }, [token]);
  const complete = async (password: string) => {
    if (!token) return;
    try {
      await api("/password-resets/complete", send("POST", { token, password }));
      setState({ kind: "completed" });
    } catch (error: unknown) {
      const code = error instanceof ApiError ? error.errorCode : null;
      if (code === "PASSWORD_RESET_EXPIRED") setState({ kind: "expired" });
      else if (code === "PASSWORD_RESET_USED") setState({ kind: "used" });
      else if (code !== "PASSWORD_TOO_SHORT") setState({ kind: "invalid" });
    }
  };
  return { state, complete };
};
