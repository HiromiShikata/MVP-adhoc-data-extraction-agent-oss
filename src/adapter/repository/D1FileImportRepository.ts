export class D1FileImportRepository {
  constructor(private readonly database: D1Database) {}
  async listBySource(tenantId: string, dataSourceId: string) {
    const rows = await this.database
      .prepare(
        "SELECT id,executed_at,row_count,result FROM data_imports WHERE tenant_id=? AND data_source_id=? ORDER BY executed_at DESC",
      )
      .bind(tenantId, dataSourceId)
      .all<Record<string, unknown>>();
    return rows.results.map((row) => ({
      id: String(row.id),
      executedAt: String(row.executed_at),
      rowCount: Number(row.row_count),
      status: String(row.result),
    }));
  }
}
