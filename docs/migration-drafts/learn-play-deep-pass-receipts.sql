-- DRAFT ONLY: deliberately not in the deployed numbered migration catalogue.
-- Assign a unique migration number after coordination with concurrent Learn/Sprouts work
-- and explicit database/Play acceptance approval. Test fixtures may apply this SQL locally.
-- Google Play purchases are NOT wallet payments; no price or ledger debit is invented.
CREATE TABLE IF NOT EXISTS learn_play_deep_pass_receipts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  token_ciphertext TEXT NOT NULL,
  product_id TEXT NOT NULL,
  order_id TEXT NOT NULL UNIQUE,
  account_binding TEXT NOT NULL,
  purchase_completed_at TEXT NOT NULL,
  duration_days INTEGER NOT NULL CHECK(duration_days BETWEEN 1 AND 365),
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending_consumption','active','revoked','expired')),
  consumed_at TEXT,
  consume_lock_until TEXT,
  verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_play_deep_user ON learn_play_deep_pass_receipts(user_id,status,expires_at);
CREATE INDEX IF NOT EXISTS idx_learn_play_deep_verify ON learn_play_deep_pass_receipts(status,verified_at);
