-- 0377: Ultra-simple 3-button Daily Cashbook separating business spend, sales,
-- and household draws. Append-only; bridges cleanly into project operating reports
-- without touching pooled wallet ledgers.
-- Manual additive D1 migration; all API routes guard with hasTable().

CREATE TABLE IF NOT EXISTS clarion_enterprise_cashbook_entries (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  user_id TEXT NOT NULL REFERENCES users(id),
  project_id TEXT REFERENCES clarion_projects(id),
  group_id TEXT REFERENCES clarion_groups(id),
  flow_kind TEXT NOT NULL CHECK(flow_kind IN ('business_spend','business_sale','household_draw','reversal')),
  amount_ugx INTEGER NOT NULL CHECK(amount_ugx > 0),
  entry_date TEXT NOT NULL,
  category_tag TEXT,
  reference_entry_id TEXT REFERENCES clarion_enterprise_cashbook_entries(id),
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK(channel IN ('in_app','ussd','offline_sync')),
  idempotency_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, idempotency_key),
  CHECK((flow_kind = 'reversal' AND reference_entry_id IS NOT NULL) OR (flow_kind != 'reversal' AND reference_entry_id IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_clarion_cashbook_user_date
  ON clarion_enterprise_cashbook_entries(environment, user_id, entry_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_clarion_cashbook_project_date
  ON clarion_enterprise_cashbook_entries(environment, project_id, entry_date DESC)
  WHERE project_id IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS trg_clarion_cashbook_no_update
  BEFORE UPDATE ON clarion_enterprise_cashbook_entries
  BEGIN SELECT RAISE(ABORT, 'cashbook entries are append-only'); END;

CREATE TRIGGER IF NOT EXISTS trg_clarion_cashbook_no_delete
  BEFORE DELETE ON clarion_enterprise_cashbook_entries
  BEGIN SELECT RAISE(ABORT, 'cashbook entries are append-only'); END;
