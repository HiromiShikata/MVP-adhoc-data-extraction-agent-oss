CREATE TABLE user_totp_secrets ( user_id TEXT PRIMARY KEY REFERENCES users(id), encrypted_secret TEXT NOT NULL, enabled_at TEXT, last_used_step INTEGER );
CREATE TABLE two_factor_challenges ( token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), mode TEXT NOT NULL, expires_at TEXT NOT NULL, failed_attempts INTEGER NOT NULL DEFAULT 0 );
CREATE TABLE two_factor_lockouts ( user_id TEXT PRIMARY KEY REFERENCES users(id), failed_attempts INTEGER NOT NULL DEFAULT 0, lock_count INTEGER NOT NULL DEFAULT 0, locked_until TEXT );
CREATE TABLE two_factor_recovery_codes ( user_id TEXT NOT NULL REFERENCES users(id), code_hash TEXT NOT NULL, PRIMARY KEY (user_id, code_hash) );
