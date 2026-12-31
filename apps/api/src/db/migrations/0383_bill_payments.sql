-- Bill payments & saved bill accounts (manual D1 migration).
-- Applied by hand; feature is gated behind `bills_enabled` (default "0")
-- and `bills_demo_mode` (default "1") so deployments remain safe before this
-- migration is applied.

CREATE TABLE IF NOT EXISTS bill_payments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'live',
  category TEXT NOT NULL,
  biller_code TEXT NOT NULL,
  biller_name TEXT NOT NULL,
  mode TEXT,
  customer_ref TEXT NOT NULL,
  customer_name TEXT,
  amount INTEGER NOT NULL,
  convenience_fee INTEGER NOT NULL DEFAULT 0,
  total_charged INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'UGX',
  payment_method TEXT NOT NULL DEFAULT 'wallet',
  collection_payment_id TEXT,
  bill_provider TEXT NOT NULL,
  bill_profile_id TEXT,
  bill_provider_ref TEXT,
  status TEXT NOT NULL DEFAULT 'processing',
  status_message TEXT,
  token_value TEXT,
  token_units TEXT,
  receipt_ref TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_bill_payments_user
  ON bill_payments (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bill_payments_status
  ON bill_payments (status, updated_at);

CREATE TABLE IF NOT EXISTS saved_bill_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  biller_code TEXT NOT NULL,
  mode TEXT,
  customer_ref TEXT NOT NULL,
  nickname TEXT NOT NULL,
  last4 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, biller_code, customer_ref)
);

CREATE INDEX IF NOT EXISTS idx_saved_bill_accounts_user
  ON saved_bill_accounts (user_id, updated_at DESC);
