-- Additive, default-off, prepaid Group plans and receipts. No automatic renewal.
CREATE TABLE IF NOT EXISTS clarion_group_tier_plans (
 group_id TEXT NOT NULL REFERENCES clarion_groups(id),
 tier TEXT NOT NULL CHECK(tier IN ('standard','vip')),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 price_ugx INTEGER NOT NULL CHECK(price_ugx>0),
 period_days INTEGER NOT NULL CHECK(period_days>0),
 benefits TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(group_id,tier)
);
CREATE TABLE IF NOT EXISTS clarion_group_paid_memberships (
 id TEXT PRIMARY KEY,
 group_id TEXT NOT NULL REFERENCES clarion_groups(id),
 payer_id TEXT NOT NULL REFERENCES users(id),
 beneficiary_id TEXT NOT NULL REFERENCES users(id),
 tier TEXT NOT NULL CHECK(tier IN ('standard','vip')),
 environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
 price_ugx INTEGER NOT NULL CHECK(price_ugx>0),
 period_days INTEGER NOT NULL CHECK(period_days>0),
 request_key TEXT NOT NULL,
 starts_at TEXT NOT NULL,
 current_period_end TEXT NOT NULL,
 cancelled_at TEXT,
 UNIQUE(payer_id,environment,request_key)
);
CREATE INDEX IF NOT EXISTS idx_group_paid_active ON clarion_group_paid_memberships(group_id,payer_id,environment,current_period_end);
