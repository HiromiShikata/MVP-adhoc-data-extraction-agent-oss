import { expect, it } from "vitest";
import { guardSelectSql } from "../../domain/sql/sqlGuard";
import { D1SqlExecutor } from "./D1SqlExecutor";

export const defineD1SqlExecutorCases = (getDatabase: () => D1Database) => {
  it("returns only the requested tenant and import rows", async () => {
    const database = getDatabase();
    await database
      .prepare(
        "INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?), (?, ?, ?)",
      )
      .bind(
        "tenant-a",
        "Tenant A",
        "2026-01-01T00:00:00.000Z",
        "tenant-b",
        "Tenant B",
        "2026-01-01T00:00:00.000Z",
      )
      .run();
    await database
      .prepare(
        "INSERT INTO users (id, tenant_id, email, display_name, created_at) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)",
      )
      .bind(
        "user-a",
        "tenant-a",
        "a@example.invalid",
        "Tenant A User",
        "2026-01-01T00:00:00.000Z",
        "user-b",
        "tenant-b",
        "b@example.invalid",
        "Tenant B User",
        "2026-01-01T00:00:00.000Z",
      )
      .run();
    await database
      .prepare(
        "INSERT INTO data_sources (id, tenant_id, name, source_url, created_at) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)",
      )
      .bind(
        "source-a",
        "tenant-a",
        "Source A",
        "https://a.example.invalid",
        "2026-01-01T00:00:00.000Z",
        "source-b",
        "tenant-b",
        "Source B",
        "https://b.example.invalid",
        "2026-01-01T00:00:00.000Z",
      )
      .run();
    await database
      .prepare(
        "INSERT INTO data_imports (id, tenant_id, data_source_id, executed_by_user_id, executed_at, row_count, result) VALUES (?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "import-a",
        "tenant-a",
        "source-a",
        "user-a",
        "2026-01-01T01:00:00.000Z",
        1,
        "ok",
        "import-a-other",
        "tenant-a",
        "source-a",
        "user-a",
        "2026-01-01T02:00:00.000Z",
        1,
        "ok",
        "import-b",
        "tenant-b",
        "source-b",
        "user-b",
        "2026-01-01T01:00:00.000Z",
        1,
        "ok",
      )
      .run();
    await database
      .prepare(
        "INSERT INTO imported_rows (id, tenant_id, data_import_id, data_source_id, row_key, fields_json) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "row-a",
        "tenant-a",
        "import-a",
        "source-a",
        "a",
        '{"store_name":"Tenant A store"}',
        "row-a-other",
        "tenant-a",
        "import-a-other",
        "source-a",
        "a-other",
        '{"store_name":"Tenant A other import"}',
        "row-b",
        "tenant-b",
        "import-b",
        "source-b",
        "b",
        '{"store_name":"Tenant B store"}',
      )
      .run();

    const guardedSql = guardSelectSql(
      "SELECT store_name, import_id FROM imported_rows ORDER BY store_name",
    );
    expect(guardedSql.ok).toBe(true);
    if (!guardedSql.ok) return;

    await expect(
      new D1SqlExecutor(database).execute({
        tenantId: "tenant-a",
        importId: "import-a",
        guardedSql: guardedSql.sql,
      }),
    ).resolves.toEqual([
      { store_name: "Tenant A store", import_id: "import-a" },
    ]);
  });

  it("returns the 10001st row needed to detect overflow", async () => {
    const database = getDatabase();
    await database
      .prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
      .bind("tenant-overflow", "Overflow Tenant", "2026-01-01T00:00:00.000Z")
      .run();
    await database
      .prepare(
        "INSERT INTO users (id, tenant_id, email, display_name, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        "user-overflow",
        "tenant-overflow",
        "overflow@example.invalid",
        "Overflow User",
        "2026-01-01T00:00:00.000Z",
      )
      .run();
    await database
      .prepare(
        "INSERT INTO data_sources (id, tenant_id, name, source_url, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        "source-overflow",
        "tenant-overflow",
        "Overflow Source",
        "https://overflow.example.invalid",
        "2026-01-01T00:00:00.000Z",
      )
      .run();
    await database
      .prepare(
        "INSERT INTO data_imports (id, tenant_id, data_source_id, executed_by_user_id, executed_at, row_count, result) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "import-overflow",
        "tenant-overflow",
        "source-overflow",
        "user-overflow",
        "2026-01-01T01:00:00.000Z",
        10001,
        "ok",
      )
      .run();
    await database
      .prepare(
        "WITH RECURSIVE sequence(number) AS (SELECT 1 UNION ALL SELECT number + 1 FROM sequence WHERE number < 10001) INSERT INTO imported_rows (id, tenant_id, data_import_id, data_source_id, row_key, fields_json) SELECT 'row-overflow-' || number, 'tenant-overflow', 'import-overflow', 'source-overflow', 'key-' || number, '{\"store_name\":\"Overflow store\"}' FROM sequence",
      )
      .run();

    const guardedSql = guardSelectSql("SELECT store_name FROM imported_rows");
    expect(guardedSql.ok).toBe(true);
    if (!guardedSql.ok) return;

    const result = await new D1SqlExecutor(database).execute({
      tenantId: "tenant-overflow",
      importId: "import-overflow",
      guardedSql: guardedSql.sql,
    });

    expect(result).toHaveLength(10001);
  });
};
