export const permissionLabels: Record<string, string> = {
  "requests.create-and-view": "依頼の作成と閲覧",
  "request-results.view": "依頼結果の閲覧",
  "data-sources.manage": "データ源の管理",
  "imports.run": "取り込みの実行",
  "spot-support.handle": "整備の依頼の対応",
  "rules-and-terms.manage": "ルールと用語の管理",
  "users.manage": "ユーザーの管理",
  "roles.manage": "ロールの管理",
  "invitations.issue": "招待の発行",
  "tenant-settings.manage": "テナント設定の管理",
  "audit-logs.view": "監査ログの閲覧",
};

export const permissionLabel = (code: string): string =>
  permissionLabels[code] ?? code;
