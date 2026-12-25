-- Synthetic tuition receipt ledger. The institution's internal ledger is not
-- the owner's wallet, a withdrawal right, a payout, or a live financial record.
CREATE TABLE IF NOT EXISTS school_tuition_sandbox_receipts (
 id TEXT PRIMARY KEY, obligation_id TEXT NOT NULL REFERENCES school_tuition_obligations(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL, payer_id TEXT NOT NULL, obligation_revision INTEGER NOT NULL CHECK(obligation_revision>=2),
 amount_ugx INTEGER NOT NULL CHECK(amount_ugx>0), expected_balance_ugx INTEGER NOT NULL CHECK(expected_balance_ugx>=amount_ugx),
 request_id TEXT NOT NULL, ledger_key TEXT NOT NULL UNIQUE, paid_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(payer_id,environment,request_id)
);
CREATE INDEX IF NOT EXISTS school_tuition_receipts_obligation ON school_tuition_sandbox_receipts(obligation_id,environment);
CREATE TABLE IF NOT EXISTS school_tuition_sandbox_refunds (
 id TEXT PRIMARY KEY, receipt_id TEXT NOT NULL REFERENCES school_tuition_sandbox_receipts(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'), owner_id TEXT NOT NULL,
 proposed_by TEXT NOT NULL, reason TEXT NOT NULL CHECK(length(reason)>0), proposed_at TEXT NOT NULL DEFAULT(datetime('now')),
 status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected')), revision INTEGER NOT NULL DEFAULT 1,
 reviewed_by TEXT, reviewed_at TEXT, review_reason TEXT, ledger_key TEXT UNIQUE,
 CHECK(proposed_by!=owner_id), CHECK(reviewed_by IS NULL OR reviewed_by=owner_id),
 CHECK((status='approved' AND ledger_key IS NOT NULL) OR (status!='approved' AND ledger_key IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS school_tuition_current_refund ON school_tuition_sandbox_refunds(receipt_id) WHERE status IN ('proposed','approved');
CREATE TRIGGER IF NOT EXISTS school_tuition_receipt_scope BEFORE INSERT ON school_tuition_sandbox_receipts
WHEN NOT EXISTS(SELECT 1 FROM school_tuition_obligations t WHERE t.id=NEW.obligation_id AND t.school_id=NEW.school_id AND t.environment=NEW.environment AND t.owner_id=NEW.owner_id AND t.payer_id=NEW.payer_id AND t.status='issued' AND t.revision=NEW.obligation_revision
 AND t.gross_ugx-t.waiver_ugx-COALESCE((SELECT SUM(r.amount_ugx) FROM school_tuition_sandbox_receipts r WHERE r.obligation_id=t.id AND r.environment=t.environment AND NOT EXISTS(SELECT 1 FROM school_tuition_sandbox_refunds f WHERE f.receipt_id=r.id AND f.status='approved')),0)=NEW.expected_balance_ugx)
BEGIN SELECT RAISE(ABORT,'invalid tuition settlement scope'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_receipt_immutable_update BEFORE UPDATE ON school_tuition_sandbox_receipts BEGIN SELECT RAISE(ABORT,'immutable tuition receipt'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_receipt_immutable_delete BEFORE DELETE ON school_tuition_sandbox_receipts BEGIN SELECT RAISE(ABORT,'immutable tuition receipt'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_refund_scope BEFORE INSERT ON school_tuition_sandbox_refunds
WHEN NEW.status!='proposed' OR NEW.revision!=1 OR NEW.reviewed_by IS NOT NULL OR NEW.ledger_key IS NOT NULL OR NOT EXISTS(SELECT 1 FROM school_tuition_sandbox_receipts r WHERE r.id=NEW.receipt_id AND r.school_id=NEW.school_id AND r.environment=NEW.environment AND r.owner_id=NEW.owner_id)
BEGIN SELECT RAISE(ABORT,'invalid tuition refund proposal'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_refund_immutable BEFORE UPDATE OF receipt_id,school_id,environment,owner_id,proposed_by,reason,proposed_at ON school_tuition_sandbox_refunds BEGIN SELECT RAISE(ABORT,'immutable tuition refund scope'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_refund_transition BEFORE UPDATE ON school_tuition_sandbox_refunds
WHEN OLD.status!='proposed' OR NEW.status NOT IN ('approved','rejected') OR NEW.revision!=OLD.revision+1 OR NEW.reviewed_by IS NOT NEW.owner_id OR NEW.reviewed_at IS NULL OR length(COALESCE(NEW.review_reason,''))=0
BEGIN SELECT RAISE(ABORT,'invalid tuition refund review'); END;
CREATE TRIGGER IF NOT EXISTS school_tuition_refund_no_delete BEFORE DELETE ON school_tuition_sandbox_refunds BEGIN SELECT RAISE(ABORT,'immutable tuition refund history'); END;
-- Never erase/void an obligation with outstanding collected funds. Refund each receipt first.
CREATE TRIGGER IF NOT EXISTS school_tuition_block_paid_void BEFORE UPDATE OF status ON school_tuition_obligations
WHEN NEW.status='void' AND EXISTS(SELECT 1 FROM school_tuition_sandbox_receipts r WHERE r.obligation_id=OLD.id AND r.environment=OLD.environment AND NOT EXISTS(SELECT 1 FROM school_tuition_sandbox_refunds f WHERE f.receipt_id=r.id AND f.status='approved'))
BEGIN SELECT RAISE(IGNORE); END;
