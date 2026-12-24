-- Additive, manual migration. A Deep Learn pass is separate from course purchases
-- and Provider Studio subscriptions. A receipt cannot renew or debit on its own.
CREATE TABLE IF NOT EXISTS learn_deep_pass_receipts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  request_key TEXT NOT NULL,
  ledger_key TEXT NOT NULL UNIQUE,
  amount_ugx INTEGER NOT NULL CHECK (amount_ugx > 0),
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  starts_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','refunded','revoked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, request_key)
);
CREATE INDEX IF NOT EXISTS idx_learn_deep_pass_user ON learn_deep_pass_receipts(user_id,status,expires_at);
