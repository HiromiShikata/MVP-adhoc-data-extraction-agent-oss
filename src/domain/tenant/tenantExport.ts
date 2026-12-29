import { TENANT_DATA_RETENTION_DAYS } from "./tenantDataRetention";

export type TenantExportStatus = "creating" | "completed";
export type TenantExport = {
  id: string;
  tenantId: string;
  status: TenantExportStatus;
  createdAt: string;
  expiresAt: string;
  fileKey: string;
};

const millisecondsPerDay = 86400000;

export const tenantExportExpiresAt = (createdAtIso: string): string => {
  const createdMilliseconds = Date.parse(createdAtIso);
  if (Number.isNaN(createdMilliseconds))
    throw new Error(`Unparsable export creation time: ${createdAtIso}`);
  return new Date(
    createdMilliseconds + TENANT_DATA_RETENTION_DAYS * millisecondsPerDay,
  ).toISOString();
};

// The key is under tenants/{tenantId}/ so the daily tenant file deletion removes it too.
export const tenantExportFileKey = (tenantId: string, exportId: string) =>
  `tenants/${tenantId}/exports/${exportId}.zip`;

export const isTenantExportExpired = (
  tenantExport: TenantExport,
  nowIso: string,
): boolean => {
  const nowMilliseconds = Date.parse(nowIso);
  if (Number.isNaN(nowMilliseconds))
    throw new Error(`Unparsable current time: ${nowIso}`);
  return nowMilliseconds > Date.parse(tenantExport.expiresAt);
};
