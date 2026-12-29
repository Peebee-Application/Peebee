-- Family Care Accounts: Beneficiary-initiated withdrawal requests.
-- Managers approve or decline the amount only; the withdrawal destination
-- (Peebee Wallet, MTN MoMo, or Airtel Money) is always at the beneficiary's discretion.

CREATE TABLE IF NOT EXISTS care_family_account_withdrawal_requests (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES care_family_wallets(id),
  beneficiary_user_id TEXT NOT NULL REFERENCES users(id),
  requested_amount_ugx INTEGER NOT NULL,
  approved_amount_ugx INTEGER,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'cancelled')),
  decided_by_user_id TEXT REFERENCES users(id),
  decision_note TEXT NOT NULL DEFAULT '',
  leeway_id TEXT REFERENCES care_family_account_leeway(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_care_fa_wreq_account ON care_family_account_withdrawal_requests(account_id, status, created_at);
