import type {
  ImportedRowRecord,
  ImportedRowRepository,
} from "../../domain/usecase/adapter-interface/repository/ImportedRowRepository";
export class D1ImportedRowRepository implements ImportedRowRepository {
  constructor(private readonly database: D1Database) {}
  private map(r: Record<string, unknown>): ImportedRowRecord {
    return {
      id: String(r.id),
      rowKey: String(r.row_key),
      dataSourceId: String(r.data_source_id),
      fields: JSON.parse(String(r.fields_json)),
    };
  }
  async saveImport(v: {
    importId: string;
    tenantId: string;
    dataSourceId: string;
    executedByUserId: string;
    executedAt: string;
    rows: ImportedRowRecord[];
  }) {
    await this.database
      .prepare(
        "INSERT INTO data_imports (id,tenant_id,data_source_id,executed_by_user_id,executed_at,row_count,result) VALUES (?,?,?,?,?,?,?)",
      )
      .bind(
        v.importId,
        v.tenantId,
        v.dataSourceId,
        v.executedByUserId,
        v.executedAt,
        v.rows.length,
        "completed",
      )
      .run();
    for (const row of v.rows)
      await this.database
        .prepare(
          "INSERT INTO imported_rows (id,tenant_id,data_import_id,data_source_id,row_key,fields_json) VALUES (?,?,?,?,?,?)",
        )
        .bind(
          row.id,
          v.tenantId,
          v.importId,
          v.dataSourceId,
          row.rowKey,
          JSON.stringify(row.fields),
        )
        .run();
  }
  async latestImportId(t: string, s: string) {
    const r = await this.database
      .prepare(
        "SELECT id FROM data_imports WHERE tenant_id=? AND data_source_id=? ORDER BY executed_at DESC LIMIT 1",
      )
      .bind(t, s)
      .first<{ id: string }>();
    return r?.id ?? null;
  }
  async previousImportId(t: string, s: string) {
    const r = await this.database
      .prepare(
        "SELECT id FROM data_imports WHERE tenant_id=? AND data_source_id=? ORDER BY executed_at DESC LIMIT 1 OFFSET 1",
      )
      .bind(t, s)
      .first<{ id: string }>();
    return r?.id ?? null;
  }
  async rowsOfImport(t: string, i: string) {
    const r = await this.database
      .prepare(
        "SELECT * FROM imported_rows WHERE tenant_id=? AND data_import_id=? ORDER BY row_key",
      )
      .bind(t, i)
      .all<Record<string, unknown>>();
    return r.results.map((x) => this.map(x));
  }
  async rowCountOfImport(t: string, i: string) {
    const r = await this.database
      .prepare(
        "SELECT COUNT(*) AS count FROM imported_rows WHERE tenant_id=? AND data_import_id=?",
      )
      .bind(t, i)
      .first<{ count: number }>();
    return Number(r?.count ?? 0);
  }
  async listBySource(t: string, s: string) {
    const r = await this.database
      .prepare(
        "SELECT id,executed_at,row_count,result FROM data_imports WHERE tenant_id=? AND data_source_id=? ORDER BY executed_at DESC",
      )
      .bind(t, s)
      .all<Record<string, unknown>>();
    return r.results.map((row) => ({
      id: String(row.id),
      executedAt: String(row.executed_at),
      rowCount: Number(row.row_count),
      status: String(row.result),
    }));
  }
}
