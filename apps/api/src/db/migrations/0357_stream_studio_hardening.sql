-- Audit 24: Stream / Creator Studio hardening
-- 1. Enforce at most one active/cancelled subscription per (user_id, channel_id, environment).
-- 2. Add idempotency_key to creator_withdrawals so client retries never double-disburse.
-- 3. Add refunding_at lock column on causes to prevent releaseCause vs admin refund-all double-spend.
-- 4. Widen donations.method CHECK constraint to include 'card' alongside 'wallet' and 'momo'.
-- All API code guards new columns with hasColumn() so deploys remain safe before D1 apply.

CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_subs_one_active
  ON channel_subscriptions (user_id, channel_id, environment)
  WHERE status IN ('active', 'cancelled');

ALTER TABLE creator_withdrawals ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_creator_withdrawals_idem
  ON creator_withdrawals (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE causes ADD COLUMN refunding_at TEXT;

CREATE TABLE IF NOT EXISTS donations_v2 (
  id TEXT PRIMARY KEY,
  cause_id TEXT NOT NULL REFERENCES causes(id),
  code TEXT NOT NULL UNIQUE,
  donor_id TEXT REFERENCES users(id),
  donor_name TEXT,
  anonymous INTEGER NOT NULL DEFAULT 0,
  message TEXT,
  amount_ugx INTEGER NOT NULL,
  fee_ugx INTEGER NOT NULL DEFAULT 0,
  tip_ugx INTEGER NOT NULL DEFAULT 0,
  method TEXT NOT NULL CHECK (method IN ('wallet', 'momo', 'card')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'successful', 'failed', 'refunded')),
  provider TEXT,
  provider_ref TEXT,
  msisdn TEXT,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO donations_v2 (id, cause_id, code, donor_id, donor_name, anonymous, message, amount_ugx, fee_ugx, tip_ugx, method, status, provider, provider_ref, msisdn, environment, created_at, updated_at)
SELECT id, cause_id, code, donor_id, donor_name, anonymous, message, amount_ugx, fee_ugx, tip_ugx, method, status, provider, provider_ref, msisdn, environment, created_at, updated_at FROM donations;
PRAGMA legacy_alter_table = ON;
DROP TABLE donations;
ALTER TABLE donations_v2 RENAME TO donations;
PRAGMA legacy_alter_table = OFF;
CREATE INDEX IF NOT EXISTS idx_donations_cause ON donations (cause_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_donations_donor ON donations (donor_id, created_at);
