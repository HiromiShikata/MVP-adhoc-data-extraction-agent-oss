import type { SsoSaveResult } from "../../domain/SsoSaveResult";

const messages: Record<SsoSaveResult, string> = {
  success: "SSO 設定を保存しました。",
  invalid_issuer: "Issuer の URL が正しくありません。",
  issuer_unreachable: "Issuer に接続できません。URL を確認してください。",
  client_secret_required: "クライアントシークレットを入力してください。",
  unavailable:
    "SSO 設定を保存できませんでした。しばらくしてから再度お試しください。",
};
export const ssoSaveErrorMessage = (result: SsoSaveResult): string =>
  messages[result];
