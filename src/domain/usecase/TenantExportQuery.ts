import { tenantDataPhaseAt } from "../tenant/tenantDataRetention";
import { isTenantExportExpired } from "../tenant/tenantExport";
import type { TenantExportFileRepository } from "./adapter-interface/repository/TenantExportFileRepository";
import type { TenantExportRepository } from "./adapter-interface/repository/TenantExportRepository";
import type { TenantRepository } from "./adapter-interface/repository/TenantRepository";

type QueryDependencies = {
  tenants: TenantRepository;
  exports: TenantExportRepository;
  files: TenantExportFileRepository;
};
type QueryScope = { tenantId: string; actorIsOwner: boolean; nowIso: string };

const isRetentionEnded = async (
  tenants: TenantRepository,
  tenantId: string,
  nowIso: string,
) => {
  const tenant = await tenants.findById(tenantId);
  return (
    !tenant || tenantDataPhaseAt(tenant.contractEndedAt, nowIso) === "deletable"
  );
};

export const listTenantExports = async (
  dependencies: QueryDependencies,
  input: QueryScope,
) => {
  if (!input.actorIsOwner) return { kind: "forbidden" as const };
  if (
    await isRetentionEnded(dependencies.tenants, input.tenantId, input.nowIso)
  )
    return { kind: "retentionEnded" as const };
  const exports = (await dependencies.exports.listByTenant(input.tenantId))
    .slice()
    .sort(
      (left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt),
    );
  return { kind: "listed" as const, exports };
};

export type TenantExportFileResult =
  | { kind: "forbidden" }
  | { kind: "retentionEnded" }
  | { kind: "notFound" }
  | { kind: "expired" }
  | { kind: "file"; fileName: string; bytes: Uint8Array };

export const getTenantExportFile = async (
  dependencies: QueryDependencies,
  input: QueryScope & { exportId: string },
): Promise<TenantExportFileResult> => {
  if (!input.actorIsOwner) return { kind: "forbidden" };
  if (
    await isRetentionEnded(dependencies.tenants, input.tenantId, input.nowIso)
  )
    return { kind: "retentionEnded" };
  const tenantExport = await dependencies.exports.findById(
    input.tenantId,
    input.exportId,
  );
  if (tenantExport?.status !== "completed") return { kind: "notFound" };
  if (isTenantExportExpired(tenantExport, input.nowIso))
    return { kind: "expired" };
  const bytes = await dependencies.files.get(tenantExport.fileKey);
  if (!bytes) return { kind: "notFound" };
  return { kind: "file", fileName: `${tenantExport.id}.zip`, bytes };
};
