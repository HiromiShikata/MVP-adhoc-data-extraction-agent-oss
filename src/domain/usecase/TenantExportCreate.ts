import {
  type TenantExport,
  tenantExportExpiresAt,
  tenantExportFileKey,
} from "../tenant/tenantExport";
import { createStoredZip } from "../zip/storedZip";
import type { TenantDataRepository } from "./adapter-interface/repository/TenantDataRepository";
import type { TenantExportFileRepository } from "./adapter-interface/repository/TenantExportFileRepository";
import type { TenantExportRepository } from "./adapter-interface/repository/TenantExportRepository";
import type { TenantRepository } from "./adapter-interface/repository/TenantRepository";
import { exportTenantData } from "./ExportTenantData";

type CreateDependencies = {
  tenants: TenantRepository;
  tenantData: TenantDataRepository;
  exports: TenantExportRepository;
  files: TenantExportFileRepository;
  newId: () => string;
};
type CreateInput = { tenantId: string; actorIsOwner: boolean; nowIso: string };
export type CreateTenantExportResult =
  | { kind: "forbidden" }
  | { kind: "retentionEnded" }
  | { kind: "created"; export: TenantExport };

// Records the export as creating first, then completes it once the archive is stored.
// A failed write leaves the record in creating, so it is never offered for download.
export const createTenantExport = async (
  dependencies: CreateDependencies,
  input: CreateInput,
): Promise<CreateTenantExportResult> => {
  const exported = await exportTenantData(
    { tenants: dependencies.tenants, tenantData: dependencies.tenantData },
    input,
  );
  if (exported.kind !== "exported") return exported;
  const exportId = dependencies.newId();
  const creating: TenantExport = {
    id: exportId,
    tenantId: input.tenantId,
    status: "creating",
    createdAt: input.nowIso,
    expiresAt: tenantExportExpiresAt(input.nowIso),
    fileKey: tenantExportFileKey(input.tenantId, exportId),
  };
  await dependencies.exports.save(creating);
  const archive = createStoredZip(
    exported.files.map((file) => ({
      name: `${file.tableName}.csv`,
      content: file.csv,
    })),
  );
  await dependencies.files.put(creating.fileKey, archive);
  const completed: TenantExport = { ...creating, status: "completed" };
  await dependencies.exports.save(completed);
  return { kind: "created", export: completed };
};
