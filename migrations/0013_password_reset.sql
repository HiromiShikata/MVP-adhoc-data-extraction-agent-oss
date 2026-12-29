CREATE TABLE password_reset_tokens ( id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), token_hash TEXT NOT NULL UNIQUE, requested_at TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT );
CREATE INDEX password_reset_tokens_user_id ON password_reset_tokens(user_id);
