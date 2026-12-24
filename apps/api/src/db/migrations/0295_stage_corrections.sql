-- 0295: Rider RSLA corrections: formal fine disputes with compensating refunds,
-- and exceptional payout recovery / reversal. Rider RSLA is non-custodial:
-- nothing here moves wallet or provider money. Cash handovers are external and
-- are recorded with independent confirmation. Apply by hand to live D1.
-- Code fails closed (503/unavailable) until these tables exist.

-- ---------------------------------------------------------------------------
-- Fine disputes. The fined member disputes a single fine journal entry. Two
-- independent current officers decide the same outcome. The original fine row
-- is never edited; an upheld dispute appends a compensating (negative) fine
-- row. A cash refund is a separate external handover the member confirms.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stage_fine_disputes (
  id TEXT PRIMARY KEY,
  stage_id TEXT NOT NULL REFERENCES stages(id),
  cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  fine_txn_id TEXT NOT NULL UNIQUE REFERENCES stage_transactions(id),
  owner_id TEXT NOT NULL REFERENCES users(id),
  fine_amount INTEGER NOT NULL CHECK (fine_amount > 0),
  assessor_id TEXT REFERENCES users(id),
  reason TEXT NOT NULL CHECK (reason IN ('not_applicable','wrong_amount','duplicate','already_paid','other')),
  evidence_reference TEXT NOT NULL,
  client_uuid TEXT NOT NULL,
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (owner_id, client_uuid)
);
CREATE INDEX IF NOT EXISTS idx_stage_fine_disputes_stage ON stage_fine_disputes(stage_id, cycle_id);

CREATE TABLE IF NOT EXISTS stage_fine_dispute_reviews (
  id TEXT PRIMARY KEY,
  dispute_id TEXT NOT NULL REFERENCES stage_fine_disputes(id),
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  reviewer_role TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('refund','reject')),
  refund_amount INTEGER NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
  settlement TEXT NOT NULL DEFAULT 'none' CHECK (settlement IN ('none','waive_unpaid','cash_refund')),
  evidence_reference TEXT NOT NULL,
  reviewed_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (dispute_id, reviewer_id),
  CHECK ((decision='reject' AND refund_amount=0 AND settlement='none') OR (decision='refund' AND refund_amount>0 AND settlement<>'none'))
);

CREATE TABLE IF NOT EXISTS stage_fine_dispute_outcomes (
  dispute_id TEXT PRIMARY KEY REFERENCES stage_fine_disputes(id),
  decision TEXT NOT NULL CHECK (decision IN ('refund','reject')),
  refund_amount INTEGER NOT NULL DEFAULT 0,
  settlement TEXT NOT NULL DEFAULT 'none',
  reviewer_a TEXT NOT NULL REFERENCES stage_fine_dispute_reviews(id),
  reviewer_b TEXT NOT NULL REFERENCES stage_fine_dispute_reviews(id),
  reversal_txn_id TEXT,
  resolved_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (reviewer_a <> reviewer_b)
);

CREATE TABLE IF NOT EXISTS stage_fine_refunds (
  dispute_id TEXT PRIMARY KEY REFERENCES stage_fine_disputes(id),
  stage_id TEXT NOT NULL REFERENCES stages(id),
  cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  member_id TEXT NOT NULL REFERENCES users(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','handed_over','confirmed')),
  handover_by TEXT REFERENCES users(id),
  handover_role TEXT,
  handover_at TEXT,
  receipt_at TEXT
);

-- Dispute evidence and decisions are append-only.
CREATE TRIGGER IF NOT EXISTS stage_fine_dispute_immutable BEFORE UPDATE ON stage_fine_disputes
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_fine_dispute_no_delete BEFORE DELETE ON stage_fine_disputes
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_fine_review_immutable BEFORE UPDATE ON stage_fine_dispute_reviews
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_fine_review_no_delete BEFORE DELETE ON stage_fine_dispute_reviews
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_fine_outcome_immutable BEFORE UPDATE ON stage_fine_dispute_outcomes
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_fine_outcome_no_delete BEFORE DELETE ON stage_fine_dispute_outcomes
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
-- A disputed fine entry itself can never be edited or removed.
CREATE TRIGGER IF NOT EXISTS stage_fine_txn_preserved_update BEFORE UPDATE ON stage_transactions
WHEN EXISTS(SELECT 1 FROM stage_fine_disputes d WHERE d.fine_txn_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_fine_txn_preserved_delete BEFORE DELETE ON stage_transactions
WHEN EXISTS(SELECT 1 FROM stage_fine_disputes d WHERE d.fine_txn_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
-- A refund can only move forward, and only the stated step may be taken.
CREATE TRIGGER IF NOT EXISTS stage_fine_refund_steps BEFORE UPDATE ON stage_fine_refunds
WHEN NOT (
  (OLD.status='pending' AND NEW.status='handed_over' AND NEW.handover_by IS NOT NULL AND NEW.handover_by<>OLD.member_id)
  OR (OLD.status='handed_over' AND NEW.status='confirmed' AND NEW.receipt_at IS NOT NULL)
) OR OLD.amount<>NEW.amount OR OLD.member_id<>NEW.member_id OR OLD.dispute_id<>NEW.dispute_id
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
-- Open disputes and unconfirmed refunds keep a cycle from being closed out,
-- so a share-out can never be computed on a fine still in question.
CREATE TRIGGER IF NOT EXISTS stage_fine_dispute_blocks_closeout BEFORE INSERT ON stage_finance_closeouts
WHEN EXISTS(SELECT 1 FROM stage_fine_disputes d WHERE d.cycle_id=NEW.cycle_id AND NOT EXISTS(SELECT 1 FROM stage_fine_dispute_outcomes o WHERE o.dispute_id=d.id))
  OR EXISTS(SELECT 1 FROM stage_fine_refunds r WHERE r.cycle_id=NEW.cycle_id AND r.status<>'confirmed')
BEGIN SELECT RAISE(ABORT,'stage_dispute_blocked'); END;
CREATE TRIGGER IF NOT EXISTS stage_fine_dispute_blocks_approval BEFORE UPDATE OF status ON stage_finance_closeouts
WHEN NEW.status='approved' AND OLD.status<>'approved' AND (
  EXISTS(SELECT 1 FROM stage_fine_disputes d WHERE d.cycle_id=NEW.cycle_id AND NOT EXISTS(SELECT 1 FROM stage_fine_dispute_outcomes o WHERE o.dispute_id=d.id))
  OR EXISTS(SELECT 1 FROM stage_fine_refunds r WHERE r.cycle_id=NEW.cycle_id AND r.status<>'confirmed'))
BEGIN SELECT RAISE(ABORT,'stage_dispute_blocked'); END;

-- ---------------------------------------------------------------------------
-- Exceptional payout recovery / reversal. After an external share-out payout
-- was confirmed, an officer may propose recovering an overpayment or reversing
-- an erroneous payout. Two independent officers approve, the recipient
-- responds, and a third person confirms the external return. Nothing is
-- deleted or edited and no wallet or provider money moves.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stage_payout_exceptions (
  id TEXT PRIMARY KEY,
  stage_id TEXT NOT NULL REFERENCES stages(id),
  cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  closeout_id TEXT NOT NULL REFERENCES stage_finance_closeouts(id),
  line_id TEXT NOT NULL REFERENCES stage_finance_closeout_lines(id),
  member_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('overpayment_recovery','erroneous_payout_reversal')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  evidence_reference TEXT NOT NULL,
  proposer_id TEXT NOT NULL REFERENCES users(id),
  proposer_role TEXT NOT NULL,
  proposer_joined_at TEXT NOT NULL,
  handover_by TEXT,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','approved','rejected','acknowledged','disputed','settled')),
  client_uuid TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT,
  recipient_response_at TEXT,
  settled_by TEXT REFERENCES users(id),
  settled_at TEXT,
  UNIQUE (proposer_id, client_uuid)
);
CREATE INDEX IF NOT EXISTS idx_stage_payout_exceptions_line ON stage_payout_exceptions(line_id, status);
CREATE INDEX IF NOT EXISTS idx_stage_payout_exceptions_member ON stage_payout_exceptions(member_id);

CREATE TABLE IF NOT EXISTS stage_payout_exception_votes (
  id TEXT PRIMARY KEY,
  exception_id TEXT NOT NULL REFERENCES stage_payout_exceptions(id),
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  reviewer_role TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approve','reject')),
  evidence_reference TEXT NOT NULL,
  voted_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (exception_id, reviewer_id)
);

CREATE TRIGGER IF NOT EXISTS stage_payout_exception_votes_immutable BEFORE UPDATE ON stage_payout_exception_votes
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_payout_exception_votes_no_delete BEFORE DELETE ON stage_payout_exception_votes
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_payout_exception_no_delete BEFORE DELETE ON stage_payout_exceptions
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_payout_exception_facts BEFORE UPDATE ON stage_payout_exceptions
WHEN OLD.line_id<>NEW.line_id OR OLD.member_id<>NEW.member_id OR OLD.amount<>NEW.amount OR OLD.kind<>NEW.kind
  OR OLD.proposer_id<>NEW.proposer_id OR OLD.evidence_reference<>NEW.evidence_reference OR OLD.reason<>NEW.reason
  OR OLD.status IN ('rejected','settled','disputed')
  OR NOT (
    (OLD.status='proposed' AND NEW.status IN ('approved','rejected'))
    OR (OLD.status='approved' AND NEW.status IN ('acknowledged','disputed'))
    OR (OLD.status='acknowledged' AND NEW.status='settled' AND NEW.settled_by IS NOT NULL AND NEW.settled_by NOT IN (OLD.member_id,OLD.proposer_id))
    OR (OLD.status=NEW.status AND OLD.status='proposed'))
BEGIN SELECT RAISE(ABORT,'stage_correction_immutable'); END;
-- The total proposed (not rejected) against a payout line can never exceed it.
CREATE TRIGGER IF NOT EXISTS stage_payout_exception_cap BEFORE INSERT ON stage_payout_exceptions
WHEN NEW.amount + COALESCE((SELECT SUM(amount) FROM stage_payout_exceptions WHERE line_id=NEW.line_id AND status NOT IN ('rejected','disputed')),0)
  > COALESCE((SELECT amount FROM stage_finance_closeout_lines WHERE id=NEW.line_id AND status='confirmed'),0)
BEGIN SELECT RAISE(ABORT,'stage_payout_exception_cap'); END;
