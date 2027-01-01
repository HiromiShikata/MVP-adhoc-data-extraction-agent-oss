ALTER TABLE tenants ADD COLUMN contract_ended_at TEXT;
CREATE TABLE deleted_tenant_records (tenant_id TEXT NOT NULL, deleted_at TEXT NOT NULL, PRIMARY KEY (tenant_id));
