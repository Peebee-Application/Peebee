-- Sandbox-only pending evidence, never offline-settled money.
CREATE TABLE IF NOT EXISTS stage_offline_cash_intents (
  stage_id TEXT NOT NULL REFERENCES stages(id), cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  member_id TEXT NOT NULL REFERENCES users(id), client_uuid TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('cash_contribution','cash_repayment')), record_id TEXT NOT NULL UNIQUE,
  shares INTEGER, loan_id TEXT REFERENCES stage_loans(id), amount INTEGER NOT NULL CHECK(amount>0),
  handover_reference TEXT NOT NULL, cycle_snapshot TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(stage_id,member_id,client_uuid), UNIQUE(stage_id,member_id,handover_reference),
  CHECK((kind='cash_contribution' AND shares>0 AND loan_id IS NULL) OR (kind='cash_repayment' AND shares IS NULL AND loan_id IS NOT NULL))
);
CREATE TRIGGER IF NOT EXISTS stage_offline_cash_intent_immutable BEFORE UPDATE ON stage_offline_cash_intents
BEGIN SELECT RAISE(ABORT,'offline intent immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_offline_cash_intent_no_delete BEFORE DELETE ON stage_offline_cash_intents
BEGIN SELECT RAISE(ABORT,'offline intent retained'); END;

-- Prospective enrollment produces neither membership nor an external
-- invitation. An independent officer reviews; rider later accepts online.
CREATE TABLE IF NOT EXISTS stage_offline_enrollments (
  id TEXT PRIMARY KEY, stage_id TEXT NOT NULL REFERENCES stages(id), cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  submitted_by TEXT NOT NULL REFERENCES users(id), target_id TEXT NOT NULL REFERENCES users(id),
  client_uuid TEXT NOT NULL, account_code_hash TEXT NOT NULL, cycle_snapshot TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_identity' CHECK(status IN ('pending_identity','invited','rejected','accepted','declined')),
  reviewed_by TEXT REFERENCES users(id), review_reference TEXT, reviewed_at TEXT, responded_at TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')), UNIQUE(stage_id,submitted_by,client_uuid)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stage_offline_one_prospect ON stage_offline_enrollments(stage_id,target_id) WHERE status IN ('pending_identity','invited');
CREATE INDEX IF NOT EXISTS idx_stage_offline_inbox ON stage_offline_enrollments(target_id,status);
CREATE TRIGGER IF NOT EXISTS stage_offline_enrollment_identity_immutable
BEFORE UPDATE OF stage_id,cycle_id,submitted_by,target_id,client_uuid,account_code_hash,cycle_snapshot ON stage_offline_enrollments
BEGIN SELECT RAISE(ABORT,'offline enrollment identity immutable'); END;
CREATE TRIGGER IF NOT EXISTS stage_offline_enrollment_no_delete BEFORE DELETE ON stage_offline_enrollments
BEGIN SELECT RAISE(ABORT,'offline enrollment retained'); END;
CREATE TRIGGER IF NOT EXISTS stage_offline_cash_uuid_guard BEFORE INSERT ON stage_offline_cash_intents
WHEN EXISTS(SELECT 1 FROM stage_offline_enrollments e WHERE e.stage_id=NEW.stage_id AND e.submitted_by=NEW.member_id AND e.client_uuid=NEW.client_uuid)
BEGIN SELECT RAISE(ABORT,'offline_uuid_conflict'); END;
CREATE TRIGGER IF NOT EXISTS stage_offline_enroll_uuid_guard BEFORE INSERT ON stage_offline_enrollments
WHEN EXISTS(SELECT 1 FROM stage_offline_cash_intents i WHERE i.stage_id=NEW.stage_id AND i.member_id=NEW.submitted_by AND i.client_uuid=NEW.client_uuid)
BEGIN SELECT RAISE(ABORT,'offline_uuid_conflict'); END;
