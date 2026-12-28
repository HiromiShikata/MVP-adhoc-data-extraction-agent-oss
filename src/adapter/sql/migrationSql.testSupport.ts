import { readdir, readFile } from "node:fs/promises";

const migrationDirectory = new URL("../../../migrations/", import.meta.url);

export const readMigrationSql = async (): Promise<string[]> => {
  const fileNames = (await readdir(migrationDirectory))
    .filter((fileName) => fileName.endsWith(".sql"))
    .sort();
  return Promise.all(
    fileNames.map((fileName) =>
      readFile(new URL(fileName, migrationDirectory), "utf8"),
    ),
  );
};
