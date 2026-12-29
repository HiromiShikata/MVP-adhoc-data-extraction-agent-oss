import type {
  DataSourceRecord,
  DataSourceRepository,
} from "../../domain/usecase/adapter-interface/repository/DataSourceRepository";
export class D1DataSourceRepository implements DataSourceRepository {
  constructor(private readonly database: D1Database) {}
  private map(row: Record<string, unknown>): DataSourceRecord {
    const source: DataSourceRecord = {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      name: String(row.name),
      sourceUrl: String(row.source_url),
      stopped: Number(row.stopped) === 1,
    };
    if (row.urls_json)
      source.urls = JSON.parse(String(row.urls_json)) as string[];
    return source;
  }
  async save(source: DataSourceRecord) {
    await this.database
      .prepare(
        "INSERT INTO data_sources (id,tenant_id,name,source_url,stopped,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,source_url=excluded.source_url,stopped=excluded.stopped",
      )
      .bind(
        source.id,
        source.tenantId,
        source.name,
        source.sourceUrl,
        source.stopped ? 1 : 0,
        new Date().toISOString(),
      )
      .run();
    if (source.urls) {
      try {
        await this.database
          .prepare("UPDATE data_sources SET urls_json=? WHERE id=?")
          .bind(JSON.stringify(source.urls), source.id)
          .run();
      } catch {}
    }
  }
  async findById(id: string) {
    const row = await this.database
      .prepare("SELECT * FROM data_sources WHERE id=?")
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async listByTenant(tenantId: string) {
    const result = await this.database
      .prepare("SELECT * FROM data_sources WHERE tenant_id=?")
      .bind(tenantId)
      .all<Record<string, unknown>>();
    return result.results.map((row) => this.map(row));
  }
  async listAll() {
    const result = await this.database
      .prepare("SELECT * FROM data_sources")
      .all<Record<string, unknown>>();
    return result.results.map((row) => this.map(row));
  }
}
