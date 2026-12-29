import { useEffect, useState } from "react";
import { ssoSaveErrorMessage } from "../adapter/presentation/ssoSaveErrorMessage";
import { SsoSettingsScreen } from "./adapter/presentation/SsoSettingsScreen";
import { useTenantSsoSettings } from "./adapter/repository/useTenantSsoSettings";
import { ssoSaveRequestFor } from "./domain/ssoSaveRequest";

export const SsoSettingsPage = () => {
  const { tenantId, settings, reload, save } = useTenantSsoSettings();
  const [enabled, setEnabled] = useState(false);
  const [issuer, setIssuer] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [enforceSso, setEnforceSso] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!settings) return;
    setEnabled(settings.configured);
    setIssuer(settings.issuer ?? "");
    setClientId(settings.clientId ?? "");
    setEnforceSso(settings.enforceSso ?? false);
    setClientSecret("");
  }, [settings]);
  const origin = window.location.origin;
  return (
    <SsoSettingsScreen
      loginUrl={tenantId ? `${origin}/api/sso/${tenantId}/start` : ""}
      callbackUrl={`${origin}/api/sso/callback`}
      enabled={enabled}
      issuer={issuer}
      clientId={clientId}
      clientSecret={clientSecret}
      secretSaved={settings?.configured ?? false}
      message={message}
      onEnabledChange={setEnabled}
      onIssuerChange={setIssuer}
      onClientIdChange={setClientId}
      onClientSecretChange={setClientSecret}
      onSave={async () => {
        const request = ssoSaveRequestFor({
          enabled,
          configured: settings?.configured ?? false,
          issuer,
          clientId,
          clientSecret,
          enforceSso,
        });
        if (request.kind === "none") {
          setMessage(null);
          return;
        }
        const result = await save(request);
        if (result === "success") await reload();
        setMessage(ssoSaveErrorMessage(result));
      }}
    />
  );
};
