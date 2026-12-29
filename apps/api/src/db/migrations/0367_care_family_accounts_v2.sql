-- Family Care Accounts v2 (Joint Medical Care Accounts):
--   - Multi-contributor & multi-spender membership (`care_family_account_members`)
--   - Manager-approved beneficiary leeway for wallet transfer or MoMo/Airtel withdrawal (`care_family_account_leeway`)
--   - Real-money funding tracking (`care_family_account_funding`)
--   - Extended ledger audit trail (`care_family_account_movements`) supporting contributions,
--     verified facility/pharmacy settlements, beneficiary wallet transfers, and MoMo/Airtel payouts
--     while keeping receipts strictly financial-only (zero clinical details).
--
-- Additive and backward-compatible with `care_family_wallets` and `care_family_wallet_ledger` (0364).

CREATE TABLE IF NOT EXISTS care_family_account_members (
  account_id TEXT NOT NULL REFERENCES care_family_wallets(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('manager', 'contributor', 'beneficiary')),
  can_contribute INTEGER NOT NULL DEFAULT 1,
  can_spend INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_care_fa_members_user ON care_family_account_members(user_id, status);

CREATE TABLE IF NOT EXISTS care_family_account_leeway (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES care_family_wallets(id),
  beneficiary_user_id TEXT NOT NULL REFERENCES users(id),
  granted_by_user_id TEXT NOT NULL REFERENCES users(id),
  max_amount_ugx INTEGER NOT NULL,
  used_amount_ugx INTEGER NOT NULL DEFAULT 0,
  allow_wallet_transfer INTEGER NOT NULL DEFAULT 1,
  allow_momo_withdraw INTEGER NOT NULL DEFAULT 1,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'used', 'revoked', 'expired')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_fa_leeway_account ON care_family_account_leeway(account_id, beneficiary_user_id, status);

CREATE TABLE IF NOT EXISTS care_family_account_funding (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES care_family_wallets(id),
  contributor_user_id TEXT NOT NULL REFERENCES users(id),
  amount_ugx INTEGER NOT NULL,
  funding_source TEXT NOT NULL CHECK (funding_source IN ('wallet', 'mobile_money', 'card', 'sandbox_simulated')),
  payment_ref TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  settled_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_care_fa_funding_account ON care_family_account_funding(account_id, created_at);

CREATE TABLE IF NOT EXISTS care_family_account_movements (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES care_family_wallets(id),
  actor_user_id TEXT NOT NULL,
  movement_type TEXT NOT NULL CHECK (
    movement_type IN ('contribution', 'facility_settlement', 'beneficiary_wallet_transfer', 'beneficiary_momo_withdrawal', 'refund')
  ),
  amount_ugx INTEGER NOT NULL,
  counterparty_label TEXT NOT NULL DEFAULT '',
  facility_id TEXT REFERENCES care_facilities(id),
  leeway_id TEXT REFERENCES care_family_account_leeway(id),
  receipt_ref TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_fa_movements_account ON care_family_account_movements(account_id, created_at);
