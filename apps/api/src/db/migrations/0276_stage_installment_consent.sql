-- Prospective opt-in plans. Historical loans retain their original terms.
ALTER TABLE stage_loans ADD COLUMN schedule_consent TEXT;
CREATE TRIGGER stage_loan_schedule_immutable BEFORE UPDATE OF schedule_consent,number_of_installments,total_repayment,amount,interest_rate,cycle_id,member_id ON stage_loans
WHEN (OLD.schedule_consent IS NOT NEW.schedule_consent) OR (OLD.schedule_consent IS NOT NULL AND (OLD.number_of_installments IS NOT NEW.number_of_installments OR OLD.total_repayment IS NOT NEW.total_repayment OR OLD.amount IS NOT NEW.amount OR OLD.interest_rate IS NOT NEW.interest_rate OR OLD.cycle_id IS NOT NEW.cycle_id OR OLD.member_id IS NOT NEW.member_id))
BEGIN SELECT RAISE(ABORT,'consented loan terms immutable'); END;
CREATE TABLE stage_repayment_reminder_preferences (
 stage_id TEXT NOT NULL REFERENCES stages(id), rider_id TEXT NOT NULL REFERENCES users(id),
 enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)), lead_days INTEGER NOT NULL DEFAULT 3 CHECK(lead_days BETWEEN 1 AND 14),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')), PRIMARY KEY(stage_id,rider_id)
);

CREATE TRIGGER stage_loan_schedule_receipt_immutable BEFORE UPDATE OF due_date,disbursement_confirmed_at ON stage_loans
WHEN OLD.schedule_consent IS NOT NULL AND OLD.disbursement_confirmed_at IS NOT NULL AND (OLD.due_date IS NOT NEW.due_date OR OLD.disbursement_confirmed_at IS NOT NEW.disbursement_confirmed_at)
BEGIN SELECT RAISE(ABORT,'consented loan receipt immutable'); END;
