import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMigrationSql } from "./migrationSql.testSupport";

export type WorkerdD1Database = {
  database: D1Database;
  dispose: () => Promise<void>;
};

export const startWorkerdD1Database = async (
  name: string,
): Promise<WorkerdD1Database> => {
  const configDirectory = await mkdtemp(join(tmpdir(), `${name}-`));
  const configPath = join(configDirectory, "wrangler.toml");
  await writeFile(
    configPath,
    [
      `name = "${name}"`,
      'compatibility_date = "2026-12-01"',
      "[[d1_databases]]",
      'binding = "DB"',
      `database_name = "${name}"`,
      'database_id = "00000000-0000-0000-0000-000000000000"',
    ].join("\n"),
  );
  const platform = await import("wrangler").then(({ getPlatformProxy }) =>
    getPlatformProxy({ configPath, persist: false, remoteBindings: false }),
  );
  for (const migration of await readMigrationSql())
    await platform.env.DB.exec(migration);
  return {
    database: platform.env.DB,
    dispose: async () => {
      await platform.dispose();
      await rm(configDirectory, { recursive: true, force: true });
    },
  };
};

export const resetD1Tables = async (database: D1Database): Promise<void> => {
  const { results } = await database
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'",
    )
    .all<{ name: string }>();
  let pending = results.map((row) => row.name);
  while (pending.length > 0) {
    const blocked: string[] = [];
    for (const table of pending) {
      try {
        await database.prepare(`DELETE FROM "${table}"`).run();
      } catch {
        blocked.push(table);
      }
    }
    if (blocked.length === pending.length)
      throw new Error(`cannot reset tables: ${blocked.join(", ")}`);
    pending = blocked;
  }
};
