import { legacyPageKey, tenantPageKey } from "./pageKey";

export type PageKeyMove = { fromKey: string; toKey: string };

export type PageKeyMigrationFailure = { fromKey: string; message: string };

export type PageKeyMigrationResult = {
  applied: boolean;
  copiedKeys: string[];
  failures: PageKeyMigrationFailure[];
};

export type MigrationStorage<Body> = {
  get(key: string): Promise<Body | null>;
  put(key: string, value: Body, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
};

const pageContentType = "text/html; charset=utf-8";

export const planPageKeyMigration = ({
  dataSources,
  storedKeys,
}: {
  dataSources: { tenantId: string; urls: string[] }[];
  storedKeys: string[];
}): PageKeyMove[] => {
  const stored = new Set(storedKeys);
  const moves = new Map<string, PageKeyMove>();
  for (const { tenantId, urls } of dataSources)
    for (const url of urls) {
      const move = {
        fromKey: legacyPageKey(url),
        toKey: tenantPageKey(tenantId, url),
      };
      if (stored.has(move.fromKey) && !stored.has(move.toKey))
        moves.set(move.toKey, move);
    }
  return [...moves.values()];
};

export const executePageKeyMigration = async <Body>({
  storage,
  moves,
  apply = false,
}: {
  storage: MigrationStorage<Body>;
  moves: PageKeyMove[];
  apply?: boolean;
}): Promise<PageKeyMigrationResult> => {
  if (!apply) return { applied: false, copiedKeys: [], failures: [] };
  const copiedKeys: string[] = [];
  const failures: PageKeyMigrationFailure[] = [];
  const movesByLegacyKey = new Map<string, PageKeyMove[]>();
  for (const move of moves) {
    const group = movesByLegacyKey.get(move.fromKey) ?? [];
    group.push(move);
    movesByLegacyKey.set(move.fromKey, group);
  }
  for (const [fromKey, group] of movesByLegacyKey) {
    try {
      const body = await storage.get(fromKey);
      if (body === null)
        throw new Error(`source object is missing: ${fromKey}`);
      const copyErrors: string[] = [];
      for (const move of group) {
        try {
          await storage.put(move.toKey, body, pageContentType);
        } catch (error) {
          copyErrors.push(
            error instanceof Error ? error.message : String(error),
          );
        }
      }
      if (copyErrors.length > 0) throw new Error(copyErrors[0]);
      await storage.delete(fromKey);
      copiedKeys.push(fromKey);
    } catch (error) {
      failures.push({
        fromKey,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { applied: true, copiedKeys, failures };
};
