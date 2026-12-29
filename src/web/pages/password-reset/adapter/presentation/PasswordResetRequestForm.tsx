import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";

export const PasswordResetRequestForm = ({
  email,
  onEmailChange,
  onSubmit,
}: {
  email: string;
  onEmailChange: (email: string) => void;
  onSubmit: () => void;
}) => (
  <form
    className="space-y-4"
    onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}
  >
    <label htmlFor="password-reset-email">
      メールアドレス
      <Input
        id="password-reset-email"
        aria-label="メールアドレス"
        type="email"
        required
        value={email}
        onChange={(event) => onEmailChange(event.target.value)}
      />
    </label>
    <Button className="w-full" type="submit">
      再設定メールを送る
    </Button>
    <div className="text-right text-sm text-blue-600">
      <a href="/login">ログインに戻る</a>
    </div>
  </form>
);
