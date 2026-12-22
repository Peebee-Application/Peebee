-- Offline replay records are server-side scope bindings, not offline settlement.
CREATE TABLE IF NOT EXISTS clarion_circle_offline_cash_intents (
 id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
 cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), user_id TEXT NOT NULL REFERENCES users(id),
 environment TEXT NOT NULL CHECK(environment='sandbox'), client_uuid TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('cash_contribution','cash_repayment')),
 loan_id TEXT REFERENCES clarion_circle_loans(id), cash_entry_id TEXT NOT NULL UNIQUE REFERENCES clarion_circle_cash_entries(id),
 synced_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(circle_id,environment,user_id,client_uuid),
 CHECK((kind='cash_contribution' AND loan_id IS NULL) OR (kind='cash_repayment' AND loan_id IS NOT NULL))
);
CREATE TRIGGER IF NOT EXISTS circle_offline_cash_immutable_update BEFORE UPDATE ON clarion_circle_offline_cash_intents BEGIN SELECT RAISE(ABORT,'offline cash intent is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_offline_cash_immutable_delete BEFORE DELETE ON clarion_circle_offline_cash_intents BEGIN SELECT RAISE(ABORT,'offline cash intent is immutable'); END;

-- The only identifier retained is the resolved Peebee user's account ID, not
-- an identification document or contact details. Independent online review
-- precedes a recipient-consented private invitation and exact cycle acceptance.
CREATE TABLE IF NOT EXISTS clarion_circle_offline_enrollments (
 id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
 cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), environment TEXT NOT NULL CHECK(environment='sandbox'),
 submitted_by TEXT NOT NULL REFERENCES users(id), target_id TEXT NOT NULL REFERENCES users(id), client_uuid TEXT NOT NULL, account_code_hash TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending_identity' CHECK(status IN ('pending_identity','invited','rejected')),
 reviewed_by TEXT REFERENCES users(id), reviewed_at TEXT, review_note TEXT,
 invitation_id TEXT UNIQUE REFERENCES clarion_circle_member_invitations(id),
 created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(circle_id,environment,submitted_by,client_uuid),
 CHECK(submitted_by<>target_id),
 CHECK(reviewed_by IS NULL OR (reviewed_by<>submitted_by AND reviewed_by<>target_id))
);
CREATE UNIQUE INDEX IF NOT EXISTS circle_offline_one_prospect ON clarion_circle_offline_enrollments(circle_id,environment,target_id) WHERE status='pending_identity';
CREATE TRIGGER IF NOT EXISTS circle_offline_enrollment_identity_immutable BEFORE UPDATE OF circle_id,cycle_id,environment,submitted_by,target_id,client_uuid,account_code_hash ON clarion_circle_offline_enrollments BEGIN SELECT RAISE(ABORT,'prospect identity is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_offline_enrollment_review_immutable BEFORE UPDATE ON clarion_circle_offline_enrollments WHEN OLD.status<>'pending_identity' BEGIN SELECT RAISE(ABORT,'prospect review is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_offline_enrollment_no_delete BEFORE DELETE ON clarion_circle_offline_enrollments BEGIN SELECT RAISE(ABORT,'prospect history is immutable'); END;
