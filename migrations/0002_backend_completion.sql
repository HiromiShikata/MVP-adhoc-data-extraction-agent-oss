ALTER TABLE data_sources ADD COLUMN urls_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE data_imports ADD COLUMN file_key TEXT;
CREATE INDEX IF NOT EXISTS data_imports_latest ON data_imports (tenant_id, data_source_id, executed_at DESC);
