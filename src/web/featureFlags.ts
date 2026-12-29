export const isPermissionAuditScreensEnabled = (
  raw: string | undefined,
): boolean => raw === "true";

export const permissionAuditScreensEnabled = isPermissionAuditScreensEnabled(
  (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env
    .VITE_PERMISSION_AUDIT_SCREENS_ENABLED,
);
