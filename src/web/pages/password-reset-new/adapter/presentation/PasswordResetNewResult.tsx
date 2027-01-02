export const PasswordResetNewResult = ({
  kind,
}: {
  kind: "completed" | "invalid" | "expired" | "used";
}) => (
  <div className="space-y-4">
    <p className="font-bold text-[#1e2973]">
      {kind === "completed"
        ? "パスワードを設定しました。"
        : kind === "invalid"
          ? "リンクが無効です"
          : kind === "expired"
            ? "リンクの期限が切れています"
            : "このリンクは使用済みです"}
    </p>
    <div className="text-right text-sm text-blue-600">
      <a href="/login">ログインに戻る</a>
    </div>
  </div>
);
