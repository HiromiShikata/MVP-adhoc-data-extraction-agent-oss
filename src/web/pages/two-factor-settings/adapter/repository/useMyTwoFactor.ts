import { useCallback, useEffect, useState } from "react";
import { api, send } from "../../../../api";
import type { TwoFactorSetup } from "../../../two-factor/domain/TwoFactor";

export type MyTwoFactorStatus = {
  enabled: boolean;
};

export const useMyTwoFactor = () => {
  const [status, setStatus] = useState<MyTwoFactorStatus | null>(null);
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const loadedStatus = await api<MyTwoFactorStatus>("/me/two-factor");
    setStatus(loadedStatus);
    if (!loadedStatus.enabled)
      setSetup(
        await api<TwoFactorSetup>("/me/two-factor/setup", send("POST", {})),
      );
  }, []);

  useEffect(() => {
    load().catch(() => setError("二要素認証の状態を読めません"));
  }, [load]);

  const enable = async (code: string) => {
    setError("");
    try {
      await api<void>("/me/two-factor/enable", send("POST", { code }));
      setSetup(null);
      await load();
    } catch {
      setError("確認コードが正しくありません");
    }
  };

  const disable = async (code: string) => {
    setError("");
    try {
      await api<void>("/me/two-factor/disable", send("POST", { code }));
      await load();
    } catch {
      setError("解除できません。確認コードを確かめてください");
    }
  };

  return {
    status,
    setup,
    error,
    enable,
    disable,
  };
};
