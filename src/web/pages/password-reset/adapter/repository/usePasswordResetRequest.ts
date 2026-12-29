import { useEffect, useState } from "react";
import { api, send } from "../../../../api";
import {
  type PasswordResetRequestConfig,
  type PasswordResetRequestForm,
  settlePasswordResetRequest,
} from "../../domain/PasswordReset";

export const usePasswordResetRequest = () => {
  const [config, setConfig] = useState<PasswordResetRequestConfig | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api<PasswordResetRequestConfig>("/config")
      .then(setConfig)
      .catch(() => setConfig({ passwordResetEnabled: false }));
  }, []);
  const submit = async (form: PasswordResetRequestForm) => {
    const outcome = await settlePasswordResetRequest(() =>
      api("/password-resets", send("POST", form)),
    );
    if (outcome === "submitted") setSubmitted(true);
    else setFailed(true);
  };
  return {
    enabled: config?.passwordResetEnabled ?? null,
    submitted,
    failed,
    submit,
  };
};
