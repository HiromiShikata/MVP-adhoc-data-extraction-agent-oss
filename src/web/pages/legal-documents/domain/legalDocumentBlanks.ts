// The only blanks in the approved texts. Each value below replaces its blank
// and nothing else in the approved text changes.
export const effectiveDateBlank = "[施行日]";
export const externalTransmissionBlank = "[各サービスの外部送信先の一覧]";
export const supportedEnvironmentBlank = "[各サービスの動作環境]";

export const externalTransmissionEntries: readonly string[] = [
  "Stripe: 支払いと契約の管理の画面に移ったときに、支払いとカードの情報を、決済のために送ります。",
  "お客様の組織が設定した認証サービス: SSO でログインするときに、ログインの情報を、本人の確認のために送ります。",
];

export const supportedEnvironmentValue =
  "Google Chrome、Microsoft Edge、Mozilla Firefox、Safari の最新版（JavaScript と Cookie を有効にした状態）";
