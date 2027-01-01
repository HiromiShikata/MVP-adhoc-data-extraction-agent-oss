ALTER TABLE tenants ADD COLUMN contract_ended_at TEXT;
ALTER TABLE tenants ADD COLUMN billing_grandfathered INTEGER NOT NULL DEFAULT 0;
UPDATE tenants SET billing_grandfathered = 1;
