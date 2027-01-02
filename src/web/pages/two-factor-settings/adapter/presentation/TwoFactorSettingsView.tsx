import { useEffect, useState } from "react";
import { encode } from "uqr";
import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import type { TwoFactorSetup } from "../../../two-factor/domain/TwoFactor";
import type { MyTwoFactorStatus } from "../repository/useMyTwoFactor";

type TwoFactorSettingsViewProps = {
  status: MyTwoFactorStatus | null;
  setup: TwoFactorSetup | null;
  error: string;
  onEnable: (code: string) => void;
  onDisable: (code: string) => void;
};

const groupedSecret = (secret: string) =>
  secret.match(/.{1,4}/g)?.join(" ") ?? secret;
const TwoFactorQrCode = ({ value }: { value: string }) => {
  const qr = encode(value);
  const path = qr.data
    .flatMap((row, rowIndex) =>
      row.flatMap((dark, columnIndex) =>
        dark ? [`M${columnIndex} ${rowIndex}h1v1h-1z`] : [],
      ),
    )
    .join(" ");
  return (
    <svg
      aria-label="認証アプリ用QRコード"
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      role="img"
    >
      <rect width={qr.size} height={qr.size} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
};

export const TwoFactorSettingsView = ({
  status,
  setup,
  error,
  onEnable,
  onDisable,
}: TwoFactorSettingsViewProps) => {
  const [code, setCode] = useState("");
  const enabled = status?.enabled;
  useEffect(() => {
    if (enabled !== undefined) setCode("");
  }, [enabled]);
  if (!status) return <p>読み込み中…</p>;
  if (status.enabled)
    return (
      <section>
        <h1>二要素認証</h1>
        <form
          className="card two-factor-disable-card"
          onSubmit={(event) => {
            event.preventDefault();
            onDisable(code);
          }}
        >
          <label htmlFor="disable-code">
            確認コード（6 桁）またはリカバリーコード
            <Input
              id="disable-code"
              value={code}
              className="two-factor-field"
              required
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <Button
            className="two-factor-submit"
            type="submit"
            variant="destructive"
          >
            解除
          </Button>
        </form>
        {error && <p className="error">{error}</p>}
      </section>
    );
  if (!setup) return <p>登録情報を準備しています…</p>;
  return (
    <section className="two-factor-settings">
      <h1>二要素認証</h1>
      <div className="two-factor-cards">
        <div className="card two-factor-setup-card">
          <h2>1 認証アプリで読み取る</h2>
          <div className="totp-qr" data-testid="totp-qr">
            <TwoFactorQrCode value={setup.otpauthUri} />
          </div>
          <strong>設定キー</strong>
          <code data-testid="totp-secret">{groupedSecret(setup.secret)}</code>
        </div>
        <form
          className="card two-factor-setup-card"
          onSubmit={(event) => {
            event.preventDefault();
            onEnable(code);
          }}
        >
          <h2>2 確認コードを入力</h2>
          <label htmlFor="enable-code">
            確認コード（6 桁）
            <Input
              id="enable-code"
              autoComplete="one-time-code"
              required
              value={code}
              className="two-factor-field"
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <Button className="two-factor-submit" type="submit">
            登録を完了
          </Button>
          <h2>3 リカバリーコード</h2>
          <div className="recovery-codes" data-testid="recovery-codes">
            {setup.recoveryCodes.map((recoveryCode) => (
              <code key={recoveryCode}>{recoveryCode}</code>
            ))}
          </div>
          <div className="recovery-actions">
            <Button
              className="two-factor-secondary"
              type="button"
              variant="outline"
              onClick={() =>
                navigator.clipboard.writeText(setup.recoveryCodes.join("\n"))
              }
            >
              コピー
            </Button>
            <Button
              className="two-factor-secondary"
              type="button"
              variant="outline"
              onClick={() => window.print()}
            >
              印刷
            </Button>
          </div>
        </form>
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  );
};
