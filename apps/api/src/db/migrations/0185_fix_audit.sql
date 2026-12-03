-- Fix audit. APPLY BY HAND, on its own. Production's d1_migrations table is missing older
-- entries, so nothing here depends on those rows. Each statement is safe by itself:
-- new tables use IF NOT EXISTS, settings use INSERT OR IGNORE.
--
-- Until this lands, the API keeps working: quote versions fall back to 1, the commission
-- ledger and in-app notices and strikes are skipped when their tables are missing, and the
-- new settings fall back to the defaults in code.
--
-- The version column is added once. If it is already there, skip that one line and run the rest.

ALTER TABLE work_offers ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS work_commission_ledger (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('settle', 'partial_refund', 'late_cancel')),
  amount_ugx INTEGER NOT NULL CHECK (amount_ugx >= 0),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_work_commission_once ON work_commission_ledger(job_id, kind);

CREATE TABLE IF NOT EXISTS work_notices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  job_id TEXT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_work_notices_user ON work_notices(user_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS work_strikes (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  job_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  environment TEXT NOT NULL DEFAULT 'live',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (job_id, provider_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_work_strikes_provider ON work_strikes(provider_id, created_at);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('work_fix_finish_code_required', '1'),
  ('work_fix_finish_code_attempts', '5'),
  ('work_fix_finish_code_lock_minutes', '15'),
  ('work_fix_selection_deadline_minutes', '60'),
  ('work_fix_min_quote_ugx', '5000'),
  ('work_fix_no_show_grace_minutes', '15'),
  ('work_fix_eta_minutes_per_km', '4'),
  ('work_fix_eta_min_minutes', '10'),
  ('work_fix_voice_max_kb', '8192'),
  ('work_fix_voice_max_seconds', '60');
