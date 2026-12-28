import type { SqlExecutorPort } from "../../domain/usecase/adapter-interface/sql/SqlExecutorPort";
export class D1SqlExecutor implements SqlExecutorPort {
  constructor(private readonly database: D1Database) {}
  async execute(v: { tenantId: string; importId: string; guardedSql: string }) {
    const query = `WITH imported_rows AS (SELECT ir.row_key,json_extract(ir.fields_json,'$.store_name') AS store_name,json_extract(ir.fields_json,'$.street_address') AS address,json_extract(ir.fields_json,'$.monthly_fee') AS monthly_fee,json_extract(ir.fields_json,'$.source_url') AS source_url,ir.data_import_id AS import_id,di.executed_at,ir.fields_json FROM main.imported_rows ir JOIN main.data_imports di ON di.id=ir.data_import_id WHERE ir.tenant_id=? AND ir.data_import_id=?) SELECT * FROM (${v.guardedSql}) LIMIT 10001`;
    const result = await this.database
      .prepare(query)
      .bind(v.tenantId, v.importId)
      .all<Record<string, string | number | null>>();
    return result.results;
  }
}
