-- Preserve the RSLA's existing non-custodial handover model. This table
-- enables the existing optional two-officer cash/Mobile Money review.
CREATE TABLE IF NOT EXISTS stage_finance_cash_reviews (
  kind TEXT NOT NULL CHECK (kind IN ('contribution','repayment')),
  record_id TEXT NOT NULL,
  stage_id TEXT NOT NULL REFERENCES stages(id),
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  reviewer_role TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  PRIMARY KEY (kind, record_id, reviewer_id)
);
CREATE INDEX IF NOT EXISTS idx_stage_finance_cash_reviews_stage ON stage_finance_cash_reviews(stage_id, kind, record_id);

-- Manual cash ledger changes are proposals, not confirmed funds.
CREATE TABLE IF NOT EXISTS stage_finance_adjustments (
  id TEXT PRIMARY KEY,
  stage_id TEXT NOT NULL REFERENCES stages(id),
  cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  proposer_id TEXT NOT NULL REFERENCES users(id),
  member_id TEXT REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('fine','expense')),
  amount INTEGER NOT NULL CHECK ((type='fine' AND amount>0) OR (type='expense' AND amount<0)),
  narrative TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewer_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_stage_finance_adjustments_stage ON stage_finance_adjustments(stage_id,status);

-- New decisions are tied to the voter's role and membership generation.
-- Legacy votes remain intact but cannot masquerade as fresh role mandates.
CREATE TABLE IF NOT EXISTS stage_finance_loan_vote_roles (
  loan_id TEXT NOT NULL REFERENCES stage_loans(id),
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  reviewer_role TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  revoked_at TEXT,
  PRIMARY KEY (loan_id,reviewer_id)
);
-- External officer handover acknowledgement is distinct from borrower receipt.
CREATE TABLE IF NOT EXISTS stage_finance_loan_handovers (
  loan_id TEXT PRIMARY KEY REFERENCES stage_loans(id),
  officer_id TEXT NOT NULL REFERENCES users(id),
  officer_role TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);


-- A role or membership change revokes prior decision authority without
-- deleting the historical votes or receipt-review rows.
CREATE TRIGGER IF NOT EXISTS stage_finance_revoke_membership_reviews
AFTER UPDATE OF role,status,joined_at ON stage_members
WHEN OLD.role<>NEW.role OR OLD.status<>NEW.status OR OLD.joined_at<>NEW.joined_at
BEGIN
  UPDATE stage_finance_cash_reviews SET revoked_at=datetime('now')
  WHERE stage_id=OLD.stage_id AND reviewer_id=OLD.rider_id AND revoked_at IS NULL;
  UPDATE stage_finance_loan_vote_roles SET revoked_at=datetime('now')
  WHERE reviewer_id=OLD.rider_id AND revoked_at IS NULL AND loan_id IN
    (SELECT id FROM stage_loans WHERE stage_id=OLD.stage_id AND status IN ('pending','approved'));
END;
