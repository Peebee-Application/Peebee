-- Preserve 0229 original draft ancestry and quarantine any pre-existing
-- unscoped cash records rather than guessing which environment owns them.
ALTER TABLE clarion_circle_cash_entries ADD COLUMN environment TEXT NOT NULL DEFAULT 'legacy_review' CHECK(environment IN ('sandbox','live','legacy_review'));
ALTER TABLE clarion_circle_cash_entries ADD COLUMN handover_reference TEXT;
CREATE INDEX IF NOT EXISTS circle_cash_environment_member ON clarion_circle_cash_entries(environment,circle_id,member_id,created_at DESC);
-- A Circle's physical receipt/handover identifier identifies one original record.
-- Corrections refer to the original id; they do not reuse the receipt key.
CREATE UNIQUE INDEX IF NOT EXISTS circle_cash_handover_once ON clarion_circle_cash_entries(environment,circle_id,handover_reference) WHERE kind='record' AND handover_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS circle_cash_correction_once ON clarion_circle_cash_entries(environment,circle_id,member_id,reference_entry_id,delta_ugx,note) WHERE kind='correction' AND environment IN ('sandbox','live');
CREATE TABLE IF NOT EXISTS clarion_circle_cash_reconciliation (
 id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 officer_id TEXT NOT NULL REFERENCES users(id),
 period TEXT NOT NULL, counted_ugx INTEGER NOT NULL CHECK(counted_ugx>=0),
 confirmed_records_ugx INTEGER NOT NULL CHECK(confirmed_records_ugx>=0),
 pending_records_ugx INTEGER NOT NULL, pending_count INTEGER NOT NULL CHECK(pending_count>=0),
 discrepancy_ugx INTEGER NOT NULL, note TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE INDEX IF NOT EXISTS circle_cash_reconciliation_lookup ON clarion_circle_cash_reconciliation(environment,circle_id,created_at DESC);
CREATE TRIGGER IF NOT EXISTS circle_cash_snapshot_no_update BEFORE UPDATE ON clarion_circle_cash_reconciliation BEGIN SELECT RAISE(ABORT,'cash snapshots are append-only'); END;
CREATE TRIGGER IF NOT EXISTS circle_cash_snapshot_no_delete BEFORE DELETE ON clarion_circle_cash_reconciliation BEGIN SELECT RAISE(ABORT,'cash snapshots are append-only'); END;
