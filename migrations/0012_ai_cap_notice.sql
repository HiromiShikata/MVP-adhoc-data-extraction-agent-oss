CREATE TABLE ai_cap_notices ( tenant_id TEXT NOT NULL REFERENCES tenants(id), month TEXT NOT NULL, claimed_at TEXT NOT NULL, PRIMARY KEY (tenant_id, month) );
