CREATE TABLE signups (id TEXT PRIMARY KEY, email TEXT NOT NULL, code_hash TEXT NOT NULL, failed_attempts INTEGER NOT NULL DEFAULT 0, expires_at TEXT NOT NULL, verified_at TEXT, completed_at TEXT, created_at TEXT NOT NULL);
ALTER TABLE tenants ADD COLUMN terms_version TEXT;
ALTER TABLE tenants ADD COLUMN terms_agreed_at TEXT;
