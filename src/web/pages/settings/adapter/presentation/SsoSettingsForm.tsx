import { Button } from "../../../../components/ui/button";
import { Checkbox } from "../../../../components/ui/checkbox";
import { Input } from "../../../../components/ui/input";

type SsoSettingsFormProps = {
  loginUrl: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  enforceSso: boolean;
  onIssuerChange: (value: string) => void;
  onClientIdChange: (value: string) => void;
  onClientSecretChange: (value: string) => void;
  onEnforceSsoChange: (value: boolean) => void;
  message: string | null;
  onSave: () => void;
};
export const SsoSettingsForm = (props: SsoSettingsFormProps) => (
  <div className="card">
    <h2>SSO</h2>
    <label htmlFor="sso-login-url">SSO ログイン URL</label>
    <Input id="sso-login-url" readOnly value={props.loginUrl} />
    <label htmlFor="sso-issuer">Issuer</label>
    <Input
      id="sso-issuer"
      value={props.issuer}
      onChange={(event) => props.onIssuerChange(event.target.value)}
    />
    <label htmlFor="sso-client-id">クライアント ID</label>
    <Input
      id="sso-client-id"
      value={props.clientId}
      onChange={(event) => props.onClientIdChange(event.target.value)}
    />
    <label htmlFor="sso-client-secret">クライアントシークレット</label>
    <Input
      id="sso-client-secret"
      type="password"
      value={props.clientSecret}
      onChange={(event) => props.onClientSecretChange(event.target.value)}
    />
    <label htmlFor="sso-enforce">
      <Checkbox
        id="sso-enforce"
        className="inline-grid align-middle"
        checked={props.enforceSso}
        onCheckedChange={(checked) =>
          props.onEnforceSsoChange(checked === true)
        }
      />{" "}
      SSO のみでログイン
    </label>
    <Button type="button" onClick={props.onSave}>
      保存
    </Button>
    {props.message !== null && <p role="status">{props.message}</p>}
  </div>
);
