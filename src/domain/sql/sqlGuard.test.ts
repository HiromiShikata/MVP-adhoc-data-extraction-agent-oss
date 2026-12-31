import { readdir, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { guardSelectSql } from "./sqlGuard";

const migrationTableNames = async () => {
  const migrationDirectory = new URL("../../../migrations/", import.meta.url);
  const migrationFiles = (await readdir(migrationDirectory))
    .filter((fileName) => fileName.endsWith(".sql"))
    .sort();
  const migrationSql = await Promise.all(
    migrationFiles.map((fileName) =>
      readFile(new URL(fileName, migrationDirectory), "utf8"),
    ),
  );
  return migrationSql.flatMap((sql) =>
    [
      ...sql.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+([a-z_][a-z0-9_]*)/gi),
    ].map((match) => match[1].toLowerCase()),
  );
};

describe("SQL guard", () => {
  it.each([
    {
      name: "imported rows",
      sql: "SELECT * FROM imported_rows",
    },
    {
      name: "AI cap notices",
      sql: "SELECT * FROM ai_cap_notices",
    },
  ])("accepts migration-managed table access: $name", ({ sql }) => {
    const result = guardSelectSql(sql);

    expect(result.ok, sql).toBe(true);
  });

  it("accepts ordinary imported_rows SELECT queries", () => {
    const acceptedQueries = [
      "SELECT store_name FROM imported_rows WHERE tenant_scope_ok = 1",
      "WITH rows AS (SELECT * FROM imported_rows) SELECT * FROM rows",
      "SELECT store_name FROM imported_rows WHERE store_name = 'users on main'",
      "SELECT store_name, COUNT(*) AS total FROM imported_rows GROUP BY store_name ORDER BY total DESC",
      "SELECT rows.store_name AS name FROM imported_rows AS rows ORDER BY name",
    ];

    for (const sql of acceptedQueries) {
      const result = guardSelectSql(sql);
      expect(result.ok, sql).toBe(true);
      if (result.ok) {
        expect(result.sql.trim().toUpperCase().startsWith("SELECT")).toBe(true);
        expect(result.sql).toContain("LIMIT 10001");
      }
    }
  });

  it("rejects every migration table access outside the imported rows scope", async () => {
    const rejectedQueries = [
      "",
      "SELECT 1; DROP TABLE x",
      "INSERT INTO imported_rows VALUES (1)",
      "UPDATE imported_rows SET store_name = 'x'",
      "DELETE FROM imported_rows",
      "DROP TABLE imported_rows",
      "ALTER TABLE imported_rows ADD COLUMN x TEXT",
      "CREATE TABLE imported_rows (x TEXT)",
      "REPLACE INTO imported_rows VALUES (1)",
      "ATTACH DATABASE 'x' AS other",
      "PRAGMA table_info(imported_rows)",
      "VACUUM",
      "SELECT * FROM users",
      "SELECT * FROM sqlite_master",
      "SELECT * FROM imported_rows -- comment",
      "SELECT * FROM imported_rows /* comment */",
      "select * from USERS",
      "SeLeCt * FrOm sqlite_master",
      "SELECT * FROM main.imported_rows",
      'SELECT * FROM "main".imported_rows',
      "SELECT * FROM `imported_rows`",
      "SELECT * FROM [imported_rows]",
      "SELECT * FROM temp.imported_rows",
      "SELECT * FROM MAIN . imported_rows",
      "SELECT * FROM imported_rows, users",
      "SELECT sqlite_version() FROM imported_rows",
      "SELECT pragma_table_info('imported_rows') FROM imported_rows",
      "WITH imported_rows AS (SELECT * FROM users) SELECT * FROM imported_rows",
    ];

    for (const tableName of [
      "users",
      "sessions",
      "invitations",
      "audit_logs",
      "spot_support_requests",
    ]) {
      rejectedQueries.push(`SELECT * FROM imported_rows, ${tableName}`);
    }

    for (const sql of rejectedQueries) {
      const result = guardSelectSql(sql);
      expect(result.ok, sql).toBe(false);
      if (!result.ok) {
        expect(result.reason.length).toBeGreaterThan(0);
      }
    }

    const tableNames = await migrationTableNames();
    const migrationTableQueries = tableNames.flatMap((tableName) => [
      `SELECT * FROM (SELECT * FROM ${tableName})`,
      `SELECT * FROM imported_rows WHERE row_key IN ${tableName}`,
    ]);

    for (const sql of [...rejectedQueries, ...migrationTableQueries]) {
      const result = guardSelectSql(sql);
      expect(result.ok, sql).toBe(false);
      if (!result.ok) {
        expect(result.reason.length).toBeGreaterThan(0);
      }
    }
  });
});
