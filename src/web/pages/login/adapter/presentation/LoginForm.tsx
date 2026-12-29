import { useState } from "react";
import { Button } from "../../../../components/ui/button";
import { Input } from "../../../../components/ui/input";
import type { LoginForm as LoginFormValues } from "../../domain/Login";
export const LoginForm = ({
  error,
  onSubmit,
  passwordResetEnabled = false,
}: {
  error: string;
  onSubmit: (values: LoginFormValues) => void;
  passwordResetEnabled?: boolean;
}) => {
  const [values, setValues] = useState<LoginFormValues>({
    email: "",
    password: "",
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(values);
      }}
    >
      <label htmlFor="email">
        メールアドレス
        <Input
          id="email"
          aria-label="メールアドレス"
          placeholder="メールアドレス"
          type="email"
          required
          value={values.email}
          onChange={(event) =>
            setValues({ ...values, email: event.target.value })
          }
        />
      </label>
      <label htmlFor="password">
        パスワード
        <Input
          id="password"
          aria-label="パスワード"
          placeholder="パスワード"
          type="password"
          required
          value={values.password}
          onChange={(event) =>
            setValues({ ...values, password: event.target.value })
          }
        />
      </label>
      {error && <p className="error">{error}</p>}
      <Button className="w-full" type="submit">
        ログイン
      </Button>
      {passwordResetEnabled && (
        <div className="text-right text-sm text-blue-600">
          <a href="/password/reset">パスワードを忘れた方</a>
        </div>
      )}
    </form>
  );
};
