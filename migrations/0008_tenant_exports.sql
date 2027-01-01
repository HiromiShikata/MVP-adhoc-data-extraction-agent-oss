CREATE TABLE tenant_exports (id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('creating', 'completed')), created_at TEXT NOT NULL, expires_at TEXT NOT NULL, file_key TEXT NOT NULL);
CREATE INDEX tenant_exports_tenant_created ON tenant_exports (tenant_id, created_at);
