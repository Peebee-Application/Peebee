-- Additive receipt schema for Google Play Billing individual Learn course purchases.
-- Apply by hand to production D1 through the reviewed migration workflow.
-- Does not enable Google Play purchases, credentials, or live billing.
-- Google Play course purchases are tracked separately from wallet_ledger / learn_transactions.
CREATE TABLE IF NOT EXISTS learn_play_course_receipts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  course_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_ciphertext TEXT NOT NULL,
  product_id TEXT NOT NULL,
  order_id TEXT NOT NULL UNIQUE,
  account_binding TEXT NOT NULL,
  purchase_completed_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending_consumption','active','revoked','expired')),
  consumed_at TEXT,
  consume_lock_until TEXT,
  verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_play_course_user ON learn_play_course_receipts(user_id, course_id, status);
CREATE INDEX IF NOT EXISTS idx_learn_play_course_verify ON learn_play_course_receipts(status, verified_at);
