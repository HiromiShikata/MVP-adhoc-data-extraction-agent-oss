type SsoSettingsScreenProps = {
  loginUrl: string;
  callbackUrl: string;
  enforceSso: boolean;
  issuer: string;
  clientId: string;
  clientSecret: string;
  secretSaved: boolean;
  message: string | null;
  loading: boolean;
  onEnforceSsoChange: (enforceSso: boolean) => void;
  onIssuerChange: (issuer: string) => void;
  onClientIdChange: (clientId: string) => void;
  onClientSecretChange: (clientSecret: string) => void;
  onSave: () => void;
};

const savedSecretMask = "●●●●●●●●●●●●";

export const SsoSettingsScreen = (props: SsoSettingsScreenProps) => (
  <section>
    <div className="page-heading">
      <h1>SSO の設定</h1>
    </div>
    <div className="card" style={{ maxWidth: 760 }}>
      <label>
        <input
          type="checkbox"
          checked={props.enforceSso}
          disabled={props.loading}
          onChange={(event) => props.onEnforceSsoChange(event.target.checked)}
        />{" "}
        <span>SSO のみでログイン</span>
      </label>
      <label>
        <span>Issuer</span>
        <input
          className="input"
          value={props.issuer}
          disabled={props.loading}
          onChange={(event) => props.onIssuerChange(event.target.value)}
        />
      </label>
      <label>
        <span>SSO ログイン URL</span>
        <input className="input" readOnly value={props.loginUrl} />
      </label>
      <label>
        <span>クライアント ID</span>
        <input
          className="input"
          value={props.clientId}
          disabled={props.loading}
          onChange={(event) => props.onClientIdChange(event.target.value)}
        />
      </label>
      <label>
        <span>クライアントシークレット</span>
        <input
          className="input"
          type="password"
          placeholder={props.secretSaved ? savedSecretMask : ""}
          value={props.clientSecret}
          disabled={props.loading}
          onChange={(event) => props.onClientSecretChange(event.target.value)}
        />
      </label>
      {props.secretSaved && (
        <span className="badge badge-success">保存済み</span>
      )}
      <label>
        <span>コールバック URL</span>
        <input className="readonly-code" readOnly value={props.callbackUrl} />
      </label>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button
          type="button"
          className="button"
          disabled={props.loading}
          onClick={props.onSave}
        >
          保存
        </button>
      </div>
      {props.message !== null && <p role="status">{props.message}</p>}
    </div>
  </section>
);
