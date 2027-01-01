import type { TenantExport } from "../../domain/tenant/tenantExport";
import type { TenantExportRepository } from "../../domain/usecase/adapter-interface/repository/TenantExportRepository";

export class D1TenantExportRepository implements TenantExportRepository {
  constructor(private readonly database: D1Database) {}
  private map(row: Record<string, unknown>): TenantExport {
    return {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      status: row.status === "completed" ? "completed" : "creating",
      createdAt: String(row.created_at),
      expiresAt: String(row.expires_at),
      fileKey: String(row.file_key),
    };
  }
  async save(tenantExport: TenantExport): Promise<void> {
    await this.database
      .prepare(
        `INSERT INTO tenant_exports (id, tenant_id, status, created_at, expires_at, file_key)
         VALUES (?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET status=excluded.status`,
      )
      .bind(
        tenantExport.id,
        tenantExport.tenantId,
        tenantExport.status,
        tenantExport.createdAt,
        tenantExport.expiresAt,
        tenantExport.fileKey,
      )
      .run();
  }
  async findById(
    tenantId: string,
    exportId: string,
  ): Promise<TenantExport | null> {
    const row = await this.database
      .prepare("SELECT * FROM tenant_exports WHERE tenant_id=? AND id=?")
      .bind(tenantId, exportId)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async listByTenant(tenantId: string): Promise<TenantExport[]> {
    const result = await this.database
      .prepare(
        "SELECT * FROM tenant_exports WHERE tenant_id=? ORDER BY created_at DESC",
      )
      .bind(tenantId)
      .all<Record<string, unknown>>();
    return result.results.map((row) => this.map(row));
  }
}
