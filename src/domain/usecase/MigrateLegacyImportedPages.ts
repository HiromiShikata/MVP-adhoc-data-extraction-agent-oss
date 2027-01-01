type LegacyPageStorage = {
  list(prefix: string): Promise<string[]>;
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

type ImportRunPageLink = {
  tenantId: string;
  url: string;
};

type ImportRunPageLinks = {
  listPageTenantLinks(): Promise<ImportRunPageLink[]>;
};

type MigrationDependencies = {
  storage: LegacyPageStorage;
  importRuns: ImportRunPageLinks;
};

type MigrationOptions = {
  execution?: "" | "execute";
  deleteUnresolvedKeys?: string[];
};

type PlannedMove = {
  from: string;
  to: string;
  tenantId: string;
  url: string;
};

type UnresolvedPage = {
  key: string;
  reason: "no_tenant_import_run" | "multiple_tenant_import_runs";
};

const legacyPagePrefix = "pages/";

const legacyPageUrl = (key: string) =>
  decodeURIComponent(key.slice(legacyPagePrefix.length));

const tenantPageKey = (tenantId: string, url: string) =>
  `tenants/${tenantId}/${legacyPagePrefix}${encodeURIComponent(url)}`;

export const migrateLegacyImportedPages = async (
  dependencies: MigrationDependencies,
  options: MigrationOptions = {},
) => {
  const links = await dependencies.importRuns.listPageTenantLinks();
  const linksByUrl = new Map<string, Set<string>>();
  for (const link of links) {
    const tenantIds = linksByUrl.get(link.url) ?? new Set<string>();
    tenantIds.add(link.tenantId);
    linksByUrl.set(link.url, tenantIds);
  }

  const plannedMoves: PlannedMove[] = [];
  const unresolved: UnresolvedPage[] = [];
  const multiTenantPages: Array<{
    key: string;
    url: string;
    tenantIds: Set<string>;
  }> = [];
  for (const key of await dependencies.storage.list(legacyPagePrefix)) {
    const url = legacyPageUrl(key);
    const tenantIds = linksByUrl.get(url);
    if (!tenantIds || tenantIds.size === 0) {
      unresolved.push({ key, reason: "no_tenant_import_run" });
      continue;
    }
    if (tenantIds.size !== 1) {
      multiTenantPages.push({ key, url, tenantIds });
      continue;
    }
    const tenantId = [...tenantIds][0];
    if (!tenantId) continue;
    plannedMoves.push({
      from: key,
      to: tenantPageKey(tenantId, url),
      tenantId,
      url,
    });
  }

  for (const page of multiTenantPages)
    for (const tenantId of page.tenantIds)
      plannedMoves.push({
        from: page.key,
        to: tenantPageKey(tenantId, page.url),
        tenantId,
        url: page.url,
      });

  if (options.execution !== "execute")
    return {
      plannedMoves,
      unresolved,
      deletedUnresolvedKeys: [],
      ignoredUnresolvedKeys: [],
    };

  const errors: unknown[] = [];
  const movesByLegacyKey = new Map<string, PlannedMove[]>();
  for (const move of plannedMoves) {
    const moves = movesByLegacyKey.get(move.from) ?? [];
    moves.push(move);
    movesByLegacyKey.set(move.from, moves);
  }
  for (const moves of movesByLegacyKey.values()) {
    const [firstMove] = moves;
    if (!firstMove) continue;
    try {
      const value = await dependencies.storage.get(firstMove.from);
      if (value === null)
        throw new Error(`Legacy page not found: ${firstMove.from}`);
      for (const move of moves) await dependencies.storage.put(move.to, value);
      await dependencies.storage.delete(firstMove.from);
    } catch (error) {
      errors.push(error);
    }
  }
  const unresolvedKeys = new Set(unresolved.map((page) => page.key));
  const deletedUnresolvedKeys: string[] = [];
  const ignoredUnresolvedKeys: string[] = [];
  for (const key of new Set(options.deleteUnresolvedKeys ?? [])) {
    if (!unresolvedKeys.has(key)) {
      ignoredUnresolvedKeys.push(key);
      continue;
    }
    try {
      await dependencies.storage.delete(key);
      deletedUnresolvedKeys.push(key);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length > 0)
    throw new AggregateError(errors, "Legacy imported page migration failed");
  return {
    plannedMoves,
    unresolved,
    deletedUnresolvedKeys,
    ignoredUnresolvedKeys,
  };
};
