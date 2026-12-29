import { useCallback, useEffect, useState } from "react";
import {
  api,
  deleteTenantSsoSettings,
  getTenantSsoSettings,
  saveTenantSsoSettings,
  type TenantSsoSettings,
} from "../../../../../api";
import type { SsoSaveResult } from "../../../domain/SsoSaveResult";
import type { SsoSaveCommand } from "../../domain/ssoSaveRequest";

export const useTenantSsoSettings = () => {
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [settings, setSettings] = useState<TenantSsoSettings | null>(null);
  const reload = useCallback(async () => {
    setSettings(await getTenantSsoSettings());
  }, []);
  useEffect(() => {
    api<{ user: { tenantId: string | null } }>("/auth/me").then((me) =>
      setTenantId(me.user.tenantId),
    );
    void reload();
  }, [reload]);
  const save = useCallback(
    (command: SsoSaveCommand): Promise<SsoSaveResult> =>
      command.kind === "put"
        ? saveTenantSsoSettings(command.body)
        : deleteTenantSsoSettings(),
    [],
  );
  return { tenantId, settings, reload, save };
};
