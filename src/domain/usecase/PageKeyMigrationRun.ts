import {
  executePageKeyMigration,
  type PageKeyMigrationFailure,
  type PageKeyMove,
  planPageKeyMigration,
} from "../import/pageKeyMigration";
import type { ImportedRowRepository } from "./adapter-interface/repository/ImportedRowRepository";
import type { PageStoragePort } from "./adapter-interface/storage/PageStoragePort";

type MigrationDataSource = {
  id: string;
  tenantId: string;
  urls: string[];
  sourceUrl?: string;
};

const urlsOf = (source: MigrationDataSource) => ({
  tenantId: source.tenantId,
  urls: [
    ...new Set([
      ...source.urls,
      ...(source.sourceUrl ? [source.sourceUrl] : []),
    ]),
  ],
});

export const runPageKeyMigration = async (
  dependencies: {
    dataSources: {
      listAll(): Promise<MigrationDataSource[]>;
    };
    storage: PageStoragePort;
    imports: Pick<ImportedRowRepository, "latestImportId">;
  },
  input: { apply: boolean },
): Promise<{
  applied: boolean;
  planned: PageKeyMove[];
  copiedKeys: string[];
  failures: PageKeyMigrationFailure[];
  unmapped: string[];
  alreadyMigrated: string[];
}> => {
  const legacyStoredKeys = await dependencies.storage.list("pages/");
  const tenantStoredKeys = await dependencies.storage.list("tenants/");
  const storedKeys = [...legacyStoredKeys, ...tenantStoredKeys];
  const registered = (await dependencies.dataSources.listAll()).map(
    (source) => ({ source, urls: urlsOf(source) }),
  );
  const imported: { tenantId: string; urls: string[] }[] = [];
  for (const { source, urls } of registered) {
    const importId = await dependencies.imports.latestImportId(
      source.tenantId,
      source.id,
    );
    if (importId !== null) imported.push(urls);
  }
  const planned = planPageKeyMigration({ dataSources: imported, storedKeys });
  const result = await executePageKeyMigration({
    storage: dependencies.storage,
    moves: planned,
    apply: input.apply,
  });

  const plannedLegacyKeys = new Set(planned.map((move) => move.fromKey));
  const tenantKeys = new Set(tenantStoredKeys);
  const importedMovesIgnoringDestinations = planPageKeyMigration({
    dataSources: imported,
    storedKeys: legacyStoredKeys,
  });
  const destinationsByLegacyKey = new Map<string, string[]>();
  for (const move of importedMovesIgnoringDestinations) {
    const destinations = destinationsByLegacyKey.get(move.fromKey) ?? [];
    destinations.push(move.toKey);
    destinationsByLegacyKey.set(move.fromKey, destinations);
  }
  const alreadyMigrated = [...destinationsByLegacyKey]
    .filter(
      ([fromKey, toKeys]) =>
        !plannedLegacyKeys.has(fromKey) &&
        toKeys.every((toKey) => tenantKeys.has(toKey)),
    )
    .map(([fromKey]) => fromKey);

  const registeredLegacyKeys = new Set(
    planPageKeyMigration({
      dataSources: registered.map(({ urls }) => urls),
      storedKeys: legacyStoredKeys,
    }).map((move) => move.fromKey),
  );
  const unmapped = legacyStoredKeys.filter(
    (key) => !registeredLegacyKeys.has(key),
  );
  return {
    applied: result.applied,
    planned,
    copiedKeys: result.copiedKeys,
    failures: result.failures,
    unmapped,
    alreadyMigrated,
  };
};
