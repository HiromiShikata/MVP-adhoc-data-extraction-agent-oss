import type {
  TenantRecord,
  TenantRepository,
} from "../../domain/usecase/adapter-interface/repository/TenantRepository";
export class D1TenantRepository implements TenantRepository {
  constructor(private readonly database: D1Database) {}
  private map(row: Record<string, unknown>): TenantRecord {
    return {
      id: String(row.id),
      name: String(row.name),
      suspended: Number(row.suspended) === 1,
      monthlyAiCapUsdMicros: Number(row.monthly_ai_cap_usd_micros),
      notifyEmail: row.notify_email as string | null,
      showCitations: Number(row.show_citations) === 1,
      blankRatioThreshold: Number(row.blank_ratio_threshold ?? 0.2),
      ...(typeof row.terms_version === "string"
        ? { agreedTermsVersion: row.terms_version }
        : {}),
      ...(typeof row.terms_agreed_at === "string"
        ? { termsAgreedAt: row.terms_agreed_at }
        : {}),
    };
  }
  async save(value: TenantRecord) {
    await this.database
      .prepare(
        "INSERT INTO tenants (id,name,suspended,monthly_ai_cap_usd_micros,notify_email,show_citations,terms_version,terms_agreed_at,created_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,suspended=excluded.suspended,monthly_ai_cap_usd_micros=excluded.monthly_ai_cap_usd_micros,notify_email=excluded.notify_email,show_citations=excluded.show_citations,terms_version=excluded.terms_version,terms_agreed_at=excluded.terms_agreed_at",
      )
      .bind(
        value.id,
        value.name,
        value.suspended ? 1 : 0,
        value.monthlyAiCapUsdMicros,
        value.notifyEmail ?? null,
        value.showCitations === false ? 0 : 1,
        value.agreedTermsVersion ?? null,
        value.termsAgreedAt ?? null,
        new Date().toISOString(),
      )
      .run();
  }
  async findById(id: string) {
    const row = await this.database
      .prepare("SELECT * FROM tenants WHERE id=?")
      .bind(id)
      .first<Record<string, unknown>>();
    return row ? this.map(row) : null;
  }
  async list() {
    const rows = await this.database
      .prepare("SELECT * FROM tenants ORDER BY created_at")
      .all<Record<string, unknown>>();
    return rows.results.map((row) => this.map(row));
  }
}
