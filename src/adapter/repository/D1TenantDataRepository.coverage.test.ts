import { describe, expect, it } from "vitest";
import { readMigrationSql } from "../sql/migrationSql.testSupport";
import {
  tenantDataDeletionStatements,
  tenantDataExportTableNames,
} from "./D1TenantDataRepository";

const migrationTenantTableNames = async () => {
  const migrationSql = await readMigrationSql();
  return migrationSql.flatMap((sql) =>
    sql
      .split(";")
      .filter((statement) => /CREATE TABLE/i.test(statement))
      .flatMap((statement) => {
        const tableName = statement.match(
          /CREATE TABLE(?: IF NOT EXISTS)?\s+([a-z_][a-z0-9_]*)/i,
        )?.[1];
        return tableName && /\btenant_id\b/i.test(statement)
          ? [tableName.toLowerCase()]
          : [];
      }),
  );
};

const deletedTenantRecordsRetentionExemption = "deleted_tenant_records";

describe("D1 tenant data repository migration coverage", () => {
  it("includes every migration tenant table in export and deletion coverage", async () => {
    const migrationTables = await migrationTenantTableNames();
    const deletionTables = tenantDataDeletionStatements.map(
      (statement) => statement.match(/DELETE FROM\s+([a-z_][a-z0-9_]*)/i)?.[1],
    );
    const expectedDeletionTables = migrationTables.filter(
      (tableName) => tableName !== deletedTenantRecordsRetentionExemption,
    );
    const coverageCases = [
      {
        actualTables: tenantDataExportTableNames,
        expectedTables: migrationTables.filter(
          (tableName) => tableName !== deletedTenantRecordsRetentionExemption,
        ),
      },
      {
        actualTables: deletionTables,
        expectedTables: expectedDeletionTables,
      },
    ];

    for (const coverageCase of coverageCases) {
      expect(coverageCase.actualTables).toEqual(
        expect.arrayContaining(coverageCase.expectedTables),
      );
    }
  });
});
