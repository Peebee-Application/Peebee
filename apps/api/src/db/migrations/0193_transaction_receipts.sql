-- Automated transaction receipts (Admin → Settings → Transaction receipts).
-- One row per receipt the platform decided on, so a webhook retry, a screen poll and the background sweep can never
-- email the same person twice for the same transaction and status. Until this file is applied, receipts stay off
-- (nothing is sent) and every payment, order and subscription flow keeps working exactly as before.
CREATE TABLE IF NOT EXISTS transaction_receipts (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('successful', 'pending', 'abandoned', 'unsuccessful')),
  user_id TEXT,
  email TEXT,
  amount INTEGER NOT NULL DEFAULT 0,
  module TEXT,
  reference TEXT,
  outcome TEXT NOT NULL DEFAULT 'sending' CHECK (outcome IN ('sending', 'sent', 'skipped', 'failed')),
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (source_type, source_id, status)
);
CREATE INDEX IF NOT EXISTS idx_transaction_receipts_created ON transaction_receipts (created_at);
CREATE INDEX IF NOT EXISTS idx_transaction_receipts_user ON transaction_receipts (user_id, created_at);

-- The receipt sweep reads only recently changed rows; these keep the two busiest reads small. (Indexes on module
-- tables are left out on purpose so this file applies even where an optional module migration has not been run.)
CREATE INDEX IF NOT EXISTS idx_payments_updated_at ON payments (updated_at);
CREATE INDEX IF NOT EXISTS idx_wallet_topups_updated_at ON wallet_topups (updated_at);
