-- Optional immutable loan schedule terms; legacy loans remain single-payment.
CREATE TABLE IF NOT EXISTS clarion_circle_cycle_installment_policy (
 cycle_id TEXT PRIMARY KEY REFERENCES clarion_circle_cycles(id),
 max_installments INTEGER NOT NULL CHECK(max_installments BETWEEN 1 AND 12)
);
CREATE TABLE IF NOT EXISTS clarion_circle_loan_installment_terms (
 loan_id TEXT PRIMARY KEY REFERENCES clarion_circle_loans(id),
 installment_count INTEGER NOT NULL CHECK(installment_count BETWEEN 1 AND 12)
);
CREATE TRIGGER IF NOT EXISTS circle_installment_policy_proposal_only BEFORE INSERT ON clarion_circle_cycle_installment_policy
WHEN NOT EXISTS(SELECT 1 FROM clarion_circle_cycles WHERE id=NEW.cycle_id AND status='proposed' AND loan_term_days>=NEW.max_installments)
BEGIN SELECT RAISE(ABORT,'installment policy must match immutable proposed term'); END;
CREATE TRIGGER IF NOT EXISTS circle_installment_terms_request_only BEFORE INSERT ON clarion_circle_loan_installment_terms
WHEN NOT EXISTS(SELECT 1 FROM clarion_circle_loans l WHERE l.id=NEW.loan_id AND l.status='requested' AND l.term_days>=NEW.installment_count AND l.amount+l.interest_amount>=NEW.installment_count AND NEW.installment_count<=COALESCE((SELECT max_installments FROM clarion_circle_cycle_installment_policy WHERE cycle_id=l.cycle_id),1))
BEGIN SELECT RAISE(ABORT,'invalid installment term'); END;
CREATE TRIGGER IF NOT EXISTS circle_installment_policy_no_update BEFORE UPDATE ON clarion_circle_cycle_installment_policy BEGIN SELECT RAISE(ABORT,'installment policy is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_installment_policy_no_delete BEFORE DELETE ON clarion_circle_cycle_installment_policy BEGIN SELECT RAISE(ABORT,'installment policy is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_installment_terms_no_update BEFORE UPDATE ON clarion_circle_loan_installment_terms BEGIN SELECT RAISE(ABORT,'installment terms are immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_installment_terms_no_delete BEFORE DELETE ON clarion_circle_loan_installment_terms BEGIN SELECT RAISE(ABORT,'installment terms are immutable'); END;
