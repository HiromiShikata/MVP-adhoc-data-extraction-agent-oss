export type PermissionKind = "dataSource" | "tenant";

export type PermissionItem = {
  code: string;
  kind: PermissionKind;
};

export type PermissionGrant = {
  code: string;
  dataSourceId: string | null;
};

export const permissionItems: PermissionItem[] = [
  { code: "requests.create-and-view", kind: "dataSource" },
  { code: "request-results.view", kind: "dataSource" },
  { code: "data-sources.manage", kind: "dataSource" },
  { code: "imports.run", kind: "dataSource" },
  { code: "spot-support.handle", kind: "dataSource" },
  { code: "rules-and-terms.manage", kind: "tenant" },
  { code: "users.manage", kind: "tenant" },
  { code: "roles.manage", kind: "tenant" },
  { code: "invitations.issue", kind: "tenant" },
  { code: "tenant-settings.manage", kind: "tenant" },
  { code: "audit-logs.view", kind: "tenant" },
];

export const canPerform = (
  grants: readonly PermissionGrant[],
  code: string,
  dataSourceId: string | null,
): boolean => {
  const item = permissionItems.find(
    (permissionItem) => permissionItem.code === code,
  );
  return grants.some(
    (grant) =>
      grant.code === code &&
      (item?.kind === "tenant" ||
        grant.dataSourceId === null ||
        grant.dataSourceId === dataSourceId),
  );
};
