-- Synthetic rehearsal records. Never read these to determine live authorization.
CREATE TABLE IF NOT EXISTS sacco_sandbox_approvals (
 id TEXT PRIMARY KEY,
 product TEXT NOT NULL CHECK(product IN ('circle_finance','circle_cash','stage_digital')),
 proposed_by TEXT NOT NULL CHECK(proposed_by GLOB 'sacco_test_finance_*'),
 proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 approved_by TEXT CHECK(approved_by GLOB 'sacco_test_accounting_*'),
 approved_at TEXT,
 CHECK(approved_by IS NULL OR approved_by<>proposed_by)
);
