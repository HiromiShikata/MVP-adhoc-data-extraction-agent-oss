import { InvitationActivationForm } from "./adapter/presentation/InvitationActivationForm";
import { useInvitationActivation } from "./adapter/repository/useInvitationActivation";
export const InvitationPage = () => {
  const activation = useInvitationActivation();
  if (activation.loading)
    return (
      <div className="center">
        <p>読み込み中…</p>
      </div>
    );
  if (!activation.info)
    return (
      <div className="center">
        {activation.error ? (
          <p>{activation.error}</p>
        ) : (
          <h1>招待が見つかりません</h1>
        )}
      </div>
    );
  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo">データ抽出</div>
        <h1>アカウントの有効化</h1>
        <InvitationActivationForm
          tenantName={activation.info.tenantName}
          name={activation.info.name}
          onSubmit={activation.accept}
          error={activation.error}
        />
      </div>
    </div>
  );
};
