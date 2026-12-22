-- Private evidence cases, immutable votes, immutable resolution.
CREATE TABLE stage_cash_disputes (
 id TEXT PRIMARY KEY, stage_id TEXT NOT NULL REFERENCES stages(id), cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
 kind TEXT NOT NULL CHECK(kind IN ('contribution','repayment')), record_id TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id),
 original_status TEXT NOT NULL CHECK(original_status IN ('pending','confirmed')), original_amount INTEGER NOT NULL CHECK(original_amount>0),
 recorder_id TEXT REFERENCES users(id), reason TEXT NOT NULL CHECK(reason IN ('wrong_amount','duplicate','not_received','other')),
 evidence_reference TEXT NOT NULL, client_uuid TEXT NOT NULL, opened_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(kind,record_id), UNIQUE(owner_id,client_uuid)
);
CREATE TABLE stage_cash_dispute_reviews (
 id TEXT PRIMARY KEY, dispute_id TEXT NOT NULL REFERENCES stage_cash_disputes(id), reviewer_id TEXT NOT NULL REFERENCES users(id),
 reviewer_role TEXT NOT NULL, joined_at TEXT NOT NULL, decision TEXT NOT NULL CHECK(decision IN ('upheld','reject_pending','correction_required')),
 evidence_reference TEXT NOT NULL, reviewed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE stage_cash_dispute_review_revocations (
 review_id TEXT PRIMARY KEY REFERENCES stage_cash_dispute_reviews(id), revoked_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE stage_cash_dispute_outcomes (
 dispute_id TEXT PRIMARY KEY REFERENCES stage_cash_disputes(id), decision TEXT NOT NULL CHECK(decision IN ('upheld','reject_pending','correction_required')),
 reviewer_a TEXT NOT NULL REFERENCES stage_cash_dispute_reviews(id), reviewer_b TEXT NOT NULL REFERENCES stage_cash_dispute_reviews(id),
 resolved_at TEXT NOT NULL DEFAULT(datetime('now')), CHECK(reviewer_a<>reviewer_b)
);
CREATE VIEW stage_cash_dispute_blockers AS SELECT d.*,COALESCE(o.decision,'open') AS case_state FROM stage_cash_disputes d LEFT JOIN stage_cash_dispute_outcomes o ON o.dispute_id=d.id WHERE o.dispute_id IS NULL OR o.decision='correction_required';
CREATE TRIGGER stage_dispute_no_case_changes BEFORE UPDATE ON stage_cash_disputes BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_no_case_delete BEFORE DELETE ON stage_cash_disputes BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_no_review_changes BEFORE UPDATE ON stage_cash_dispute_reviews BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_no_review_delete BEFORE DELETE ON stage_cash_dispute_reviews BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_no_outcome_changes BEFORE UPDATE ON stage_cash_dispute_outcomes BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_no_outcome_delete BEFORE DELETE ON stage_cash_dispute_outcomes BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_no_revocation_changes BEFORE UPDATE ON stage_cash_dispute_review_revocations BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_no_revocation_delete BEFORE DELETE ON stage_cash_dispute_review_revocations BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_revoke_mandate AFTER UPDATE OF role,status,joined_at ON stage_members
WHEN OLD.role<>NEW.role OR OLD.status<>NEW.status OR OLD.joined_at<>NEW.joined_at
BEGIN INSERT OR IGNORE INTO stage_cash_dispute_review_revocations(review_id)
 SELECT r.id FROM stage_cash_dispute_reviews r JOIN stage_cash_disputes d ON d.id=r.dispute_id WHERE d.stage_id=OLD.stage_id AND r.reviewer_id=OLD.rider_id;
END;
CREATE TRIGGER stage_dispute_block_contribution BEFORE UPDATE OF status ON stage_contributions
WHEN NEW.status<>OLD.status AND EXISTS(SELECT 1 FROM stage_cash_dispute_blockers d WHERE d.kind='contribution' AND d.record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'stage_dispute_blocked'); END;
CREATE TRIGGER stage_dispute_block_repayment BEFORE UPDATE OF status ON stage_repayments
WHEN NEW.status<>OLD.status AND EXISTS(SELECT 1 FROM stage_cash_dispute_blockers d WHERE d.kind='repayment' AND d.record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'stage_dispute_blocked'); END;
CREATE TRIGGER stage_dispute_closeout_proposal BEFORE INSERT ON stage_finance_closeouts
WHEN EXISTS(SELECT 1 FROM stage_cash_dispute_blockers d WHERE d.cycle_id=NEW.cycle_id)
BEGIN SELECT RAISE(ABORT,'stage_dispute_blocked'); END;
CREATE TRIGGER stage_dispute_closeout_approval BEFORE UPDATE OF status ON stage_finance_closeouts
WHEN NEW.status='approved' AND OLD.status<>'approved' AND EXISTS(SELECT 1 FROM stage_cash_dispute_blockers d WHERE d.cycle_id=NEW.cycle_id)
BEGIN SELECT RAISE(ABORT,'stage_dispute_blocked'); END;
-- A confirmed record in question cannot finance additional commitments.
CREATE TRIGGER stage_dispute_loan_commitment BEFORE INSERT ON stage_loans
WHEN EXISTS(SELECT 1 FROM stage_cash_dispute_blockers d WHERE d.cycle_id=NEW.cycle_id AND d.original_status='confirmed')
BEGIN SELECT RAISE(ABORT,'stage_dispute_blocked'); END;
CREATE TRIGGER stage_dispute_loan_handover BEFORE INSERT ON stage_finance_loan_handovers
WHEN EXISTS(SELECT 1 FROM stage_cash_dispute_blockers d JOIN stage_loans l ON l.cycle_id=d.cycle_id WHERE l.id=NEW.loan_id AND d.original_status='confirmed')
BEGIN SELECT RAISE(ABORT,'stage_dispute_blocked'); END;
-- Preserve original receipt evidence even after a case is resolved.
CREATE TRIGGER stage_dispute_contribution_evidence BEFORE UPDATE OF proof_photo_key,amount,member_id,cycle_id,method ON stage_contributions
WHEN EXISTS(SELECT 1 FROM stage_cash_disputes d WHERE d.kind='contribution' AND d.record_id=OLD.id)
AND (OLD.proof_photo_key IS NOT NEW.proof_photo_key OR OLD.amount IS NOT NEW.amount OR OLD.member_id IS NOT NEW.member_id OR OLD.cycle_id IS NOT NEW.cycle_id OR OLD.method IS NOT NEW.method)
BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_repayment_evidence BEFORE UPDATE OF proof_photo_key,amount,loan_id,method ON stage_repayments
WHEN EXISTS(SELECT 1 FROM stage_cash_disputes d WHERE d.kind='repayment' AND d.record_id=OLD.id)
AND (OLD.proof_photo_key IS NOT NEW.proof_photo_key OR OLD.amount IS NOT NEW.amount OR OLD.loan_id IS NOT NEW.loan_id OR OLD.method IS NOT NEW.method)
BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_revoke_deleted_membership AFTER DELETE ON stage_members
BEGIN INSERT OR IGNORE INTO stage_cash_dispute_review_revocations(review_id) SELECT r.id FROM stage_cash_dispute_reviews r JOIN stage_cash_disputes d ON d.id=r.dispute_id WHERE d.stage_id=OLD.stage_id AND r.reviewer_id=OLD.rider_id; END;
CREATE TRIGGER stage_dispute_revoke_user_status AFTER UPDATE OF status ON users WHEN OLD.status<>NEW.status
BEGIN INSERT OR IGNORE INTO stage_cash_dispute_review_revocations(review_id) SELECT id FROM stage_cash_dispute_reviews WHERE reviewer_id=OLD.id; END;
CREATE TRIGGER stage_dispute_revoke_rider_verification AFTER UPDATE OF verified ON riders WHEN OLD.verified<>NEW.verified
BEGIN INSERT OR IGNORE INTO stage_cash_dispute_review_revocations(review_id) SELECT id FROM stage_cash_dispute_reviews WHERE reviewer_id=OLD.user_id; END;
CREATE TRIGGER stage_dispute_preserve_contribution BEFORE DELETE ON stage_contributions
WHEN EXISTS(SELECT 1 FROM stage_cash_disputes d WHERE d.kind='contribution' AND d.record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_preserve_repayment BEFORE DELETE ON stage_repayments
WHEN EXISTS(SELECT 1 FROM stage_cash_disputes d WHERE d.kind='repayment' AND d.record_id=OLD.id)
BEGIN SELECT RAISE(ABORT,'stage_dispute_immutable'); END;
CREATE TRIGGER stage_dispute_outcome_requires_quorum BEFORE INSERT ON stage_cash_dispute_outcomes
WHEN (SELECT COUNT(DISTINCT r.reviewer_id) FROM stage_cash_dispute_reviews r JOIN stage_cash_disputes d ON d.id=r.dispute_id
 JOIN stage_members m ON m.stage_id=d.stage_id AND m.rider_id=r.reviewer_id JOIN users u ON u.id=m.rider_id JOIN riders rd ON rd.user_id=m.rider_id
 WHERE r.id IN (NEW.reviewer_a,NEW.reviewer_b) AND r.dispute_id=NEW.dispute_id AND r.decision=NEW.decision
 AND ((d.original_status='pending' AND NEW.decision IN ('upheld','reject_pending')) OR (d.original_status='confirmed' AND NEW.decision IN ('upheld','correction_required')))
 AND m.status='active' AND m.role=r.reviewer_role AND m.joined_at=r.joined_at AND m.role IN ('chairman','vice_chairman','secretary','treasurer','money_counter','mobilizer')
 AND u.status='active' AND rd.verified=1 AND m.rider_id<>d.owner_id AND (d.recorder_id IS NULL OR m.rider_id<>d.recorder_id)
 AND NOT EXISTS(SELECT 1 FROM stage_cash_dispute_review_revocations v WHERE v.review_id=r.id)
 AND NOT EXISTS(SELECT 1 FROM stage_finance_cash_reviews cr WHERE cr.kind=d.kind AND cr.record_id=d.record_id AND cr.reviewer_id=r.reviewer_id))<>2
BEGIN SELECT RAISE(ABORT,'stage_dispute_blocked'); END;
