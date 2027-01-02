import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";

export const PasswordResetNewForm = ({
  password,
  confirmation,
  onPasswordChange,
  onConfirmationChange,
  onSubmit,
}: {
  password: string;
  confirmation: string;
  onPasswordChange: (password: string) => void;
  onConfirmationChange: (confirmation: string) => void;
  onSubmit: () => void;
}) => (
  <form
    className="space-y-4"
    onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}
  >
    <label htmlFor="password-reset-new-password">
      新しいパスワード
      <Input
        id="password-reset-new-password"
        aria-label="新しいパスワード"
        type="password"
        minLength={12}
        required
        value={password}
        onChange={(event) => onPasswordChange(event.target.value)}
      />
    </label>
    <label htmlFor="password-reset-new-confirmation">
      新しいパスワード（確認）
      <Input
        id="password-reset-new-confirmation"
        aria-label="新しいパスワード（確認）"
        type="password"
        minLength={12}
        required
        value={confirmation}
        onChange={(event) => onConfirmationChange(event.target.value)}
      />
    </label>
    <Button
      className="w-full"
      type="submit"
      disabled={password.length < 12 || password !== confirmation}
    >
      パスワードを設定
    </Button>
  </form>
);
