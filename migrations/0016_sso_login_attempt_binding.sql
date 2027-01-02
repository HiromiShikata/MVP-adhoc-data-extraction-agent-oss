ALTER TABLE sso_login_attempts ADD COLUMN binding_hash TEXT NOT NULL DEFAULT '';
-- Attempts created before this migration have no browser binding and can never pass the binding check; remove them.
DELETE FROM sso_login_attempts;
