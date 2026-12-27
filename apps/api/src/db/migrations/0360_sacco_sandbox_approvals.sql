-- Synthetic rehearsal records. Never read these to determine live authorization.
CREATE TABLE IF NOT EXISTS sacco_sandbox_approvals (
 id TEXT PRIMARY KEY,
 product TEXT NOT NULL CHECK(product IN ('circle_finance','circle_cash','stage_digital')),
 proposed_by TEXT NOT NULL CHECK(proposed_by GLOB 'sacco_test_finance_*'),
 proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 approved_by TEXT CHECK(approved_by GLOB 'sacco_test_accounting_*'),
 approved_at TEXT,
 CHECK(approved_by IS NULL OR approved_by<>proposed_by),
 CHECK((approved_by IS NULL)=(approved_at IS NULL))
);
-- Approval facts and history cannot be replaced or removed.
CREATE TRIGGER IF NOT EXISTS sacco_sandbox_approval_immutable
BEFORE UPDATE ON sacco_sandbox_approvals
WHEN OLD.approved_by IS NOT NULL OR NEW.approved_by IS NULL
 OR NEW.id<>OLD.id OR NEW.product<>OLD.product
 OR NEW.proposed_by<>OLD.proposed_by OR NEW.proposed_at<>OLD.proposed_at
BEGIN
 SELECT RAISE(ABORT,'immutable_sacco_sandbox_approval');
END;
CREATE TRIGGER IF NOT EXISTS sacco_sandbox_approval_no_delete
BEFORE DELETE ON sacco_sandbox_approvals
BEGIN
 SELECT RAISE(ABORT,'immutable_sacco_sandbox_approval');
END;
