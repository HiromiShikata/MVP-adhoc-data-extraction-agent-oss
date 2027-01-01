import { expect, it } from "vitest";
import { D1TenantDataRepository } from "./D1TenantDataRepository";

const seed = async (database: D1Database) => {
  await database.batch([
    database
      .prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
      .bind("tenant-target", "Example Corp", "2026-01-01T00:00:00.000Z"),
    database
      .prepare("INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)")
      .bind("tenant-other", "Fictional Tenant", "2026-01-01T00:00:00.000Z"),
    database
      .prepare(
        "INSERT INTO users (id, tenant_id, email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "user-target",
        "tenant-target",
        "target@example.invalid",
        "Target",
        "hash",
        "2026-01-01T00:00:00.000Z",
      ),
    database
      .prepare(
        "INSERT INTO users (id, tenant_id, email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "user-other",
        "tenant-other",
        "other@example.invalid",
        "Other",
        "hash",
        "2026-01-01T00:00:00.000Z",
      ),
    database
      .prepare("INSERT INTO roles (id, tenant_id, name) VALUES (?, ?, ?)")
      .bind("role-target", "tenant-target", "Owner"),
    database
      .prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)")
      .bind("user-target", "role-target"),
    database
      .prepare(
        "INSERT INTO role_permissions (role_id, permission_code) VALUES (?, ?)",
      )
      .bind("role-target", "requests.create-and-view"),
    database
      .prepare(
        "INSERT INTO data_sources (id, tenant_id, name, source_url, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        "source-target",
        "tenant-target",
        "Source",
        "https://example.invalid/source",
        "2026-01-01T00:00:00.000Z",
      ),
    database
      .prepare(
        "INSERT INTO data_imports (id, tenant_id, data_source_id, executed_by_user_id, executed_at, row_count, result) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "import-target",
        "tenant-target",
        "source-target",
        "user-target",
        "2026-01-01T00:00:00.000Z",
        1,
        "ok",
      ),
    database
      .prepare(
        "INSERT INTO imported_rows (id, tenant_id, data_import_id, data_source_id, row_key, fields_json) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "row-target",
        "tenant-target",
        "import-target",
        "source-target",
        "one",
        "{}",
      ),
    database
      .prepare(
        "INSERT INTO questions (id, tenant_id, asked_by_user_id, question_text, asked_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        "question-target",
        "tenant-target",
        "user-target",
        "Question",
        "2026-01-01T00:00:00.000Z",
      ),
    database
      .prepare(
        "INSERT INTO answers (id, tenant_id, question_id, status, columns_json, rows_json, sql_text, definitions_json, cost_usd_micros, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "answer-target",
        "tenant-target",
        "question-target",
        "answered",
        "[]",
        "[]",
        "SELECT 1",
        "[]",
        1,
        "2026-01-01T00:00:00.000Z",
      ),
    database
      .prepare(
        "INSERT INTO citations (id, tenant_id, answer_id, imported_row_id) VALUES (?, ?, ?, ?)",
      )
      .bind("citation-target", "tenant-target", "answer-target", "row-target"),
    database
      .prepare(
        "INSERT INTO terms (id, tenant_id, name, definition, status, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "term-target",
        "tenant-target",
        "term",
        "definition",
        "active",
        "2026-01-01T00:00:00.000Z",
      ),
    database
      .prepare(
        "INSERT INTO rules (id, tenant_id, title, body, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        "rule-target",
        "tenant-target",
        "rule",
        "body",
        "2026-01-01T00:00:00.000Z",
      ),
    database
      .prepare(
        "INSERT INTO spot_support_requests (id, tenant_id, question_id, reason, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "support-target",
        "tenant-target",
        "question-target",
        "reason",
        "open",
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      ),
    database
      .prepare(
        "INSERT INTO ai_usage (id, tenant_id, question_id, cost_usd_micros, recorded_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        "usage-target",
        "tenant-target",
        "question-target",
        1,
        "2026-01-01T00:00:00.000Z",
      ),
    database
      .prepare(
        "INSERT INTO audit_logs (id, tenant_id, user_id, action, detail, occurred_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(
        "audit-target",
        "tenant-target",
        "user-target",
        "created",
        "detail",
        "2026-01-01T00:00:00.000Z",
      ),
  ]);
};

export const defineD1TenantDataRepositoryCases = (
  getDatabase: () => D1Database,
) => {
  it("exports only the target tenant and deletes its rows with an audit record", async () => {
    const database = getDatabase();
    await seed(database);
    const repository = new D1TenantDataRepository(database);
    const tables = await repository.exportTables("tenant-target");
    const users = tables.find((table) => table.name === "users");
    expect(users?.columns).toEqual(
      expect.arrayContaining(["id", "tenant_id", "display_name"]),
    );
    expect(users?.rows).toEqual([expect.arrayContaining(["user-target"])]);
    expect(users?.rows.flat()).not.toContain("user-other");
    expect(
      tables.find((table) => table.name === "deleted_tenant_records"),
    ).toBeUndefined();

    await repository.deleteTenantData(
      "tenant-target",
      "2026-04-02T00:00:00.000Z",
    );
    const remainingTarget = await database
      .prepare("SELECT COUNT(*) AS count FROM users WHERE tenant_id = ?")
      .bind("tenant-target")
      .first<{ count: number }>();
    const remainingOther = await database
      .prepare("SELECT COUNT(*) AS count FROM users WHERE tenant_id = ?")
      .bind("tenant-other")
      .first<{ count: number }>();
    const deleted = await database
      .prepare("SELECT tenant_id, deleted_at FROM deleted_tenant_records")
      .all();
    expect(remainingTarget?.count).toBe(0);
    expect(remainingOther?.count).toBe(1);
    expect(deleted.results).toEqual([
      { tenant_id: "tenant-target", deleted_at: "2026-04-02T00:00:00.000Z" },
    ]);
  });

  it("deletes target tenant SSO rows while keeping other tenants and recording deletion", async () => {
    const database = getDatabase();
    await seed(database);
    await database.batch([
      database
        .prepare(
          "INSERT INTO tenant_identity_providers (tenant_id, issuer, client_id, client_secret_ciphertext, client_secret_iv, enforce_sso, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          "tenant-target",
          "https://idp.target.example",
          "client-target",
          "cipher-target",
          "iv-target",
          1,
          "2026-01-01T00:00:00.000Z",
        ),
      database
        .prepare(
          "INSERT INTO tenant_identity_providers (tenant_id, issuer, client_id, client_secret_ciphertext, client_secret_iv, enforce_sso, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          "tenant-other",
          "https://idp.other.example",
          "client-other",
          "cipher-other",
          "iv-other",
          0,
          "2026-01-01T00:00:00.000Z",
        ),
      database
        .prepare(
          "INSERT INTO sso_login_attempts (state_hash, tenant_id, nonce, code_verifier, expires_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(
          "state-target",
          "tenant-target",
          "nonce-target",
          "verifier-target",
          "2026-01-01T01:00:00.000Z",
        ),
      database
        .prepare(
          "INSERT INTO sso_login_attempts (state_hash, tenant_id, nonce, code_verifier, expires_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(
          "state-other",
          "tenant-other",
          "nonce-other",
          "verifier-other",
          "2026-01-01T01:00:00.000Z",
        ),
    ]);

    const repository = new D1TenantDataRepository(database);
    await repository.deleteTenantData(
      "tenant-target",
      "2026-04-02T00:00:00.000Z",
    );

    const identityProviders = await database
      .prepare(
        "SELECT tenant_id FROM tenant_identity_providers ORDER BY tenant_id",
      )
      .all<{ tenant_id: string }>();
    const loginAttempts = await database
      .prepare("SELECT tenant_id FROM sso_login_attempts ORDER BY tenant_id")
      .all<{ tenant_id: string }>();
    const deleted = await database
      .prepare("SELECT tenant_id, deleted_at FROM deleted_tenant_records")
      .all();
    expect(identityProviders.results).toEqual([{ tenant_id: "tenant-other" }]);
    expect(loginAttempts.results).toEqual([{ tenant_id: "tenant-other" }]);
    expect(deleted.results).toEqual([
      { tenant_id: "tenant-target", deleted_at: "2026-04-02T00:00:00.000Z" },
    ]);
  });

  it("exports SSO login attempts without secret material and exports tenant records", async () => {
    const database = getDatabase();
    await seed(database);
    await database.batch([
      database
        .prepare(
          "INSERT INTO sso_login_attempts (state_hash, tenant_id, nonce, code_verifier, expires_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(
          "state-target",
          "tenant-target",
          "nonce-target",
          "verifier-target",
          "2026-01-01T01:00:00.000Z",
        ),
      database
        .prepare(
          "INSERT INTO tenant_exports (id, tenant_id, status, created_at, expires_at, file_key) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(
          "export-target",
          "tenant-target",
          "completed",
          "2026-01-01T00:00:00.000Z",
          "2026-04-01T00:00:00.000Z",
          "tenant-target/export.csv",
        ),
    ]);

    const repository = new D1TenantDataRepository(database);
    const tables = await repository.exportTables("tenant-target");
    const loginAttempts = tables.find(
      (table) => table.name === "sso_login_attempts",
    );
    const tenantExports = tables.find(
      (table) => table.name === "tenant_exports",
    );

    expect(loginAttempts?.columns).toEqual([
      "state_hash",
      "tenant_id",
      "expires_at",
    ]);
    expect(loginAttempts?.rows).toEqual([
      ["state-target", "tenant-target", "2026-01-01T01:00:00.000Z"],
    ]);
    expect(loginAttempts?.columns).not.toContain("nonce");
    expect(loginAttempts?.columns).not.toContain("code_verifier");
    expect(tenantExports?.rows).toEqual([
      [
        "export-target",
        "tenant-target",
        "completed",
        "2026-01-01T00:00:00.000Z",
        "2026-04-01T00:00:00.000Z",
        "tenant-target/export.csv",
      ],
    ]);
  });

  it("deletes sessions before their tenant users", async () => {
    const database = getDatabase();
    await seed(database);
    await database
      .prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
      )
      .bind("session-target", "user-target", "2026-12-31T00:00:00.000Z")
      .run();
    const repository = new D1TenantDataRepository(database);

    await expect(
      repository.deleteTenantData("tenant-target", "2026-04-02T00:00:00.000Z"),
    ).resolves.toBeUndefined();
    const sessions = await database
      .prepare("SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?")
      .bind("user-target")
      .first<{ count: number }>();
    const deleted = await database
      .prepare("SELECT tenant_id, deleted_at FROM deleted_tenant_records")
      .all();
    expect(sessions?.count).toBe(0);
    expect(deleted.results).toEqual([
      { tenant_id: "tenant-target", deleted_at: "2026-04-02T00:00:00.000Z" },
    ]);
  });
};
