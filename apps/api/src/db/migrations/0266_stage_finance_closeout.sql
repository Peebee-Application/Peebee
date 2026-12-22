-- Explicit, non-custodial stage cycle share-out. No provider or wallet writes.
CREATE TABLE IF NOT EXISTS stage_finance_closeouts (
  id TEXT PRIMARY KEY,
  stage_id TEXT NOT NULL REFERENCES stages(id),
  cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  proposer_id TEXT NOT NULL REFERENCES users(id),
  proposer_role TEXT NOT NULL,
  proposer_joined_at TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>=0),
  accrued_fines INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','approved','closed','cancelled')),
  approved_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  approved_at TEXT,
  closed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stage_finance_one_closeout
  ON stage_finance_closeouts(cycle_id) WHERE status IN ('proposed','approved','closed');

CREATE TABLE IF NOT EXISTS stage_finance_closeout_lines (
  id TEXT PRIMARY KEY,
  closeout_id TEXT NOT NULL REFERENCES stage_finance_closeouts(id),
  member_id TEXT NOT NULL REFERENCES users(id),
  contributed INTEGER NOT NULL CHECK(contributed>0),
  amount INTEGER NOT NULL CHECK(amount>=0),
  status TEXT NOT NULL CHECK(status IN ('pending','handed_over','confirmed','zero')),
  handover_by TEXT REFERENCES users(id),
  handover_at TEXT,
  receipt_at TEXT,
  UNIQUE(closeout_id,member_id)
);
CREATE INDEX IF NOT EXISTS idx_stage_closeout_own_lines ON stage_finance_closeout_lines(member_id);

-- Once a specific snapshot is approved by two people, no new intents or
-- ordinary journal movements can change that cycle while external payouts
-- settle. Database guards cover races across different Worker requests.
CREATE TRIGGER IF NOT EXISTS stage_closeout_block_contributions
BEFORE INSERT ON stage_contributions
WHEN EXISTS(SELECT 1 FROM stage_finance_closeouts WHERE cycle_id=NEW.cycle_id AND status IN ('approved','closed'))
BEGIN SELECT RAISE(ABORT,'stage_closeout_frozen'); END;

CREATE TRIGGER IF NOT EXISTS stage_closeout_block_loans
BEFORE INSERT ON stage_loans
WHEN EXISTS(SELECT 1 FROM stage_finance_closeouts WHERE cycle_id=NEW.cycle_id AND status IN ('approved','closed'))
BEGIN SELECT RAISE(ABORT,'stage_closeout_frozen'); END;

CREATE TRIGGER IF NOT EXISTS stage_closeout_block_repayments
BEFORE INSERT ON stage_repayments
WHEN EXISTS(SELECT 1 FROM stage_loans l JOIN stage_finance_closeouts o ON o.cycle_id=l.cycle_id WHERE l.id=NEW.loan_id AND o.status IN ('approved','closed'))
BEGIN SELECT RAISE(ABORT,'stage_closeout_frozen'); END;

CREATE TRIGGER IF NOT EXISTS stage_closeout_block_adjustments
BEFORE INSERT ON stage_finance_adjustments
WHEN EXISTS(SELECT 1 FROM stage_finance_closeouts WHERE cycle_id=NEW.cycle_id AND status IN ('approved','closed'))
BEGIN SELECT RAISE(ABORT,'stage_closeout_frozen'); END;

CREATE TRIGGER IF NOT EXISTS stage_closeout_guard_journal
BEFORE INSERT ON stage_transactions
WHEN EXISTS(SELECT 1 FROM stage_finance_closeouts WHERE cycle_id=NEW.cycle_id AND status IN ('approved','closed'))
AND NOT (
  NEW.type='share_out' AND EXISTS(
    SELECT 1 FROM stage_finance_closeout_lines l JOIN stage_finance_closeouts c ON c.id=l.closeout_id
    WHERE c.cycle_id=NEW.cycle_id AND c.stage_id=NEW.stage_id AND c.status='approved'
    AND l.id=NEW.related_id AND l.member_id=NEW.member_id AND l.status='confirmed' AND l.amount>0 AND NEW.amount=-l.amount
  ) AND NOT EXISTS(SELECT 1 FROM stage_transactions WHERE type='share_out' AND related_id=NEW.related_id)
)
BEGIN SELECT RAISE(ABORT,'stage_closeout_frozen'); END;

CREATE TRIGGER IF NOT EXISTS stage_closeout_lock_line_facts
BEFORE UPDATE OF closeout_id,member_id,contributed,amount ON stage_finance_closeout_lines
WHEN OLD.closeout_id<>NEW.closeout_id OR OLD.member_id<>NEW.member_id OR OLD.contributed<>NEW.contributed OR OLD.amount<>NEW.amount
BEGIN SELECT RAISE(ABORT,'stage_closeout_line_immutable'); END;

CREATE TRIGGER IF NOT EXISTS stage_closeout_no_line_delete
BEFORE DELETE ON stage_finance_closeout_lines
BEGIN SELECT RAISE(ABORT,'stage_closeout_line_immutable'); END;


-- Cancel unapproved proposals if the proposer loses their elected mandate;
-- approved external handover obligations survive officer replacement.
CREATE TRIGGER IF NOT EXISTS stage_closeout_revoke_proposer
AFTER UPDATE OF role,status,joined_at ON stage_members
WHEN OLD.role<>NEW.role OR OLD.status<>NEW.status OR OLD.joined_at<>NEW.joined_at
BEGIN
  UPDATE stage_finance_closeouts SET status='cancelled'
  WHERE stage_id=OLD.stage_id AND proposer_id=OLD.rider_id AND status='proposed';
END;
