import { useState } from "react";
import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
export const InvitationActivationForm = ({
  tenantName,
  name,
  error,
  onSubmit,
}: {
  tenantName: string;
  name: string;
  error: string;
  onSubmit: (password: string) => void;
}) => {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  return (
    <div>
      <p>招待元: {tenantName}</p>
      <label htmlFor="password">
        パスワード（12文字以上）
        <Input
          id="password"
          aria-label="パスワード"
          placeholder="パスワード"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          minLength={12}
          required
        />
      </label>
      <label htmlFor="password-confirm">
        パスワード（確認）
        <Input
          id="password-confirm"
          aria-label="パスワード（確認）"
          placeholder="パスワード（確認）"
          type="password"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          minLength={12}
          required
        />
      </label>
      {error && <p className="error">{error}</p>}
      <Button
        className="w-full"
        disabled={password.length < 12 || password !== confirmation}
        onClick={() => onSubmit(password)}
      >
        アカウント作成
      </Button>
      <div className="mt-4 rounded bg-amber-50 p-3 text-sm text-amber-800">
        有効期限: 発行から72時間（JST）。使用後は再利用できません。
      </div>
      <span className="sr-only">{name}</span>
    </div>
  );
};
