-- System-wide Peebee Purpose Accounts:
-- Peebee-only monitored spend accounts that funders can lock to specific categories
-- (e.g. Groceries & Household, School & Stationery, Health & Care) or run in monitor-only mode,
-- with full itemized receipts for non-medical purchases and treatment-private receipts for Care.
-- Also adds `allow_purpose_account` to `care_family_account_leeway` for Admin-controlled
-- payout destination permissions on Family Care Account releases.

CREATE TABLE IF NOT EXISTS purpose_accounts (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  purpose_note TEXT,
  restriction_mode TEXT NOT NULL DEFAULT 'category_locked' CHECK (restriction_mode IN ('category_locked', 'monitor_only')),
  allowed_categories_json TEXT NOT NULL DEFAULT '[]',
  balance_ugx INTEGER NOT NULL DEFAULT 0,
  monthly_limit_ugx INTEGER NOT NULL DEFAULT 500000,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'frozen', 'closed')),
  source_family_account_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_purpose_accounts_owner ON purpose_accounts(owner_user_id, status, created_at);

CREATE TABLE IF NOT EXISTS purpose_account_members (
  account_id TEXT NOT NULL REFERENCES purpose_accounts(id),
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('funder', 'manager', 'spender')),
  can_fund INTEGER NOT NULL DEFAULT 0,
  can_spend INTEGER NOT NULL DEFAULT 0,
  can_monitor INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'removed')),
  added_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_purpose_account_members_user ON purpose_account_members(user_id, status);

CREATE TABLE IF NOT EXISTS purpose_account_transactions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES purpose_accounts(id),
  actor_user_id TEXT NOT NULL,
  tx_type TEXT NOT NULL CHECK (tx_type IN ('fund', 'spend', 'refund', 'care_release_in', 'return_to_funder')),
  amount_ugx INTEGER NOT NULL,
  category TEXT,
  merchant_name TEXT,
  order_id TEXT,
  receipt_ref TEXT,
  is_medical_private INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_purpose_account_tx_account ON purpose_account_transactions(account_id, created_at);

CREATE TABLE IF NOT EXISTS purpose_account_receipt_items (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES purpose_account_transactions(id),
  account_id TEXT NOT NULL REFERENCES purpose_accounts(id),
  item_name TEXT NOT NULL,
  item_category TEXT,
  quantity REAL NOT NULL DEFAULT 1,
  unit_price_ugx INTEGER NOT NULL,
  line_total_ugx INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_purpose_account_items_tx ON purpose_account_receipt_items(transaction_id);

ALTER TABLE care_family_account_leeway ADD COLUMN allow_purpose_account INTEGER NOT NULL DEFAULT 1;
