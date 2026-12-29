import type { PermissionKind } from "../../../domain/permission/permissionItems";

export type DataSourceOptionsResult<T> =
  { status: "loaded"; sources: T[] } | { status: "failed"; sources: [] };

export const loadDataSourceOptions = async <T>(
  fetchSources: () => Promise<T[]>,
): Promise<DataSourceOptionsResult<T>> => {
  try {
    return { status: "loaded", sources: await fetchSources() };
  } catch {
    return { status: "failed", sources: [] };
  }
};

export const roleSaveBlockedByFailedSources = (
  sourcesStatus: "loaded" | "failed",
  selectedPermissionKinds: PermissionKind[],
): boolean =>
  sourcesStatus === "failed" && selectedPermissionKinds.includes("dataSource");
