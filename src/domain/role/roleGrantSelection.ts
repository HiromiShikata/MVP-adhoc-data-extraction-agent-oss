import {
  type PermissionGrant,
  permissionItems,
} from "../permission/permissionItems";

export type RoleGrantScope =
  { kind: "all" } | { kind: "dataSource"; dataSourceId: string };

export type RoleGrantSelection = {
  code: string;
  scope: RoleGrantScope;
};

export const dataSourceScopeAvailability = (
  sourcesStatus: "loaded" | "failed",
): { allDataSources: true; specificDataSource: boolean } => ({
  allDataSources: true,
  specificDataSource: sourcesStatus === "loaded",
});

export const roleGrantsFromSelections = (
  selections: RoleGrantSelection[],
): PermissionGrant[] => {
  const selectedCodes = new Set<string>();
  const grants: PermissionGrant[] = [];
  for (const selection of selections) {
    if (selectedCodes.has(selection.code)) continue;
    const permission = permissionItems.find(
      (permissionItem) => permissionItem.code === selection.code,
    );
    if (!permission) continue;
    selectedCodes.add(selection.code);
    grants.push({
      code: selection.code,
      dataSourceId:
        permission.kind === "dataSource" &&
        selection.scope.kind === "dataSource"
          ? selection.scope.dataSourceId
          : null,
    });
  }
  return permissionItems
    .filter((permissionItem) =>
      grants.some((grant) => grant.code === permissionItem.code),
    )
    .map(
      (permissionItem) =>
        grants.find(
          (grant) => grant.code === permissionItem.code,
        ) as PermissionGrant,
    );
};
