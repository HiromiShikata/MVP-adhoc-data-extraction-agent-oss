CREATE INDEX audit_logs_by_tenant_occurred_at ON audit_logs (tenant_id, occurred_at);
