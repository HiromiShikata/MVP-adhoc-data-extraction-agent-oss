export const PasswordResetRequestComplete = () => (
  <div className="space-y-4">
    <p>
      再設定のメールを送りました。メールが届かない場合は、入力したメールアドレスを確かめてください。
    </p>
    <div className="text-right text-sm text-blue-600">
      <a href="/login">ログインに戻る</a>
    </div>
  </div>
);
