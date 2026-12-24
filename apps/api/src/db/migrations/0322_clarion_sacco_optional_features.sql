-- 0294: Optional SACCO / Clarion Circles & Rider RSLA features + Live-mode schema readiness.
-- Every feature enabled by these tables is gated behind an independent Admin switch defaulting OFF.

-- 1. Automated loan repayment reminders (privacy-safe preferences + idempotent delivery log)
CREATE TABLE IF NOT EXISTS clarion_circle_repayment_reminder_prefs (
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
  lead_days INTEGER NOT NULL DEFAULT 3 CHECK(lead_days BETWEEN 1 AND 14),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(circle_id, user_id)
);

CREATE TABLE IF NOT EXISTS sacco_repayment_reminder_log (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK(scope IN ('circle','stage')),
  entity_id TEXT NOT NULL,
  loan_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  installment_key TEXT NOT NULL,
  window_kind TEXT NOT NULL CHECK(window_kind IN ('upcoming','due','overdue')),
  channel TEXT NOT NULL CHECK(channel IN ('in_app','push','sms')),
  status TEXT NOT NULL CHECK(status IN ('sent','simulated','failed')),
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(scope, loan_id, installment_key, window_kind, channel)
);
CREATE INDEX IF NOT EXISTS idx_sacco_reminder_log_user ON sacco_repayment_reminder_log(user_id, created_at DESC);

-- 2. Loan default marking, restructuring & bad-debt write-off (2-officer independent review)
CREATE TABLE IF NOT EXISTS clarion_circle_loan_default_cases (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
  cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
  loan_id TEXT NOT NULL REFERENCES clarion_circle_loans(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
  kind TEXT NOT NULL CHECK(kind IN ('mark_defaulted','restructure','write_off')),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','approved','rejected')),
  proposed_by TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  recovery_note TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_circle_default_cases_cycle ON clarion_circle_loan_default_cases(cycle_id, loan_id);

CREATE TABLE IF NOT EXISTS clarion_circle_loan_default_votes (
  case_id TEXT NOT NULL REFERENCES clarion_circle_loan_default_cases(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('approve','reject')),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(case_id, user_id)
);

CREATE TABLE IF NOT EXISTS stage_loan_default_cases (
  id TEXT PRIMARY KEY,
  stage_id TEXT NOT NULL REFERENCES stages(id),
  cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  loan_id TEXT NOT NULL REFERENCES stage_loans(id),
  kind TEXT NOT NULL CHECK(kind IN ('mark_defaulted','restructure','write_off')),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','approved','rejected')),
  proposed_by TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  recovery_note TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_stage_default_cases_cycle ON stage_loan_default_cases(cycle_id, loan_id);

CREATE TABLE IF NOT EXISTS stage_loan_default_votes (
  case_id TEXT NOT NULL REFERENCES stage_loan_default_cases(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('approve','reject')),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(case_id, rider_id)
);

-- 3. Separate Social / Welfare / Emergency Fund pots (strictly isolated from share savings)
CREATE TABLE IF NOT EXISTS clarion_circle_social_fund_entries (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('contribution','grant')),
  amount_ugx INTEGER NOT NULL CHECK(amount_ugx > 0),
  method TEXT NOT NULL CHECK(method IN ('wallet','external_cash')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected','paid')),
  request_key TEXT NOT NULL,
  reference_note TEXT NOT NULL,
  proposed_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  resolved_at TEXT,
  UNIQUE(circle_id, environment, user_id, request_key)
);
CREATE INDEX IF NOT EXISTS idx_circle_social_fund_circle ON clarion_circle_social_fund_entries(circle_id, environment, created_at DESC);

CREATE TABLE IF NOT EXISTS clarion_circle_social_fund_votes (
  entry_id TEXT NOT NULL REFERENCES clarion_circle_social_fund_entries(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('approve','reject')),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(entry_id, user_id)
);

CREATE TABLE IF NOT EXISTS stage_social_fund_entries (
  id TEXT PRIMARY KEY,
  stage_id TEXT NOT NULL REFERENCES stages(id),
  cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  member_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('contribution','grant')),
  amount_ugx INTEGER NOT NULL CHECK(amount_ugx > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected','handed_over','received')),
  request_key TEXT NOT NULL,
  reference_note TEXT NOT NULL,
  proposed_by TEXT NOT NULL REFERENCES users(id),
  handover_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  resolved_at TEXT,
  UNIQUE(stage_id, member_id, request_key)
);
CREATE INDEX IF NOT EXISTS idx_stage_social_fund_stage ON stage_social_fund_entries(stage_id, cycle_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stage_social_fund_votes (
  entry_id TEXT NOT NULL REFERENCES stage_social_fund_entries(id),
  rider_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('approve','reject')),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(entry_id, rider_id)
);

-- 4. Geographic / field-agent enrollment metadata on Clarion Circles (phone-private)
CREATE TABLE IF NOT EXISTS clarion_circle_geo_profiles (
  circle_id TEXT PRIMARY KEY REFERENCES clarion_circles(id),
  district TEXT NOT NULL,
  subcounty TEXT,
  parish TEXT,
  village_note TEXT,
  field_agent_name TEXT,
  field_agent_code TEXT,
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT(datetime('now'))
);

CREATE TABLE IF NOT EXISTS clarion_circle_field_enrollments (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
  submitted_by TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL REFERENCES users(id),
  account_code_hash TEXT NOT NULL,
  district TEXT NOT NULL,
  subcounty TEXT,
  parish TEXT,
  village_note TEXT,
  field_agent_code TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN ('pending_review','invited','rejected')),
  reviewed_by TEXT REFERENCES users(id),
  review_note TEXT,
  invitation_id TEXT UNIQUE REFERENCES clarion_circle_member_invitations(id),
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  reviewed_at TEXT,
  CHECK(submitted_by <> target_id),
  CHECK(reviewed_by IS NULL OR (reviewed_by <> submitted_by AND reviewed_by <> target_id))
);
CREATE INDEX IF NOT EXISTS idx_circle_field_enrollments_circle ON clarion_circle_field_enrollments(circle_id, environment, status);

-- 5. Optional offline loan approval attestations (staged only — never disburse offline)
CREATE TABLE IF NOT EXISTS clarion_circle_offline_loan_approvals (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
  cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
  loan_id TEXT NOT NULL REFERENCES clarion_circle_loans(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
  officer_id TEXT NOT NULL REFERENCES users(id),
  client_uuid TEXT NOT NULL,
  decision TEXT NOT NULL CHECK(decision IN ('approve','decline')),
  status TEXT NOT NULL CHECK(status IN ('applied','rejected')),
  rejection_reason TEXT,
  synced_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(circle_id, environment, officer_id, client_uuid)
);

CREATE TABLE IF NOT EXISTS stage_offline_loan_approvals (
  id TEXT PRIMARY KEY,
  stage_id TEXT NOT NULL REFERENCES stages(id),
  cycle_id TEXT NOT NULL REFERENCES stage_cycles(id),
  loan_id TEXT NOT NULL REFERENCES stage_loans(id),
  officer_id TEXT NOT NULL REFERENCES users(id),
  client_uuid TEXT NOT NULL,
  decision TEXT NOT NULL CHECK(decision IN ('approved','rejected')),
  cycle_snapshot TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('applied','rejected')),
  rejection_reason TEXT,
  synced_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(stage_id, officer_id, client_uuid)
);

-- 6. Live SMS / USSD delivery audit log (privacy-safe: never stores balances/amounts)
CREATE TABLE IF NOT EXISTS sacco_sms_delivery_log (
  id TEXT PRIMARY KEY,
  scope TEXT NOT NULL CHECK(scope IN ('circle','stage')),
  entity_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  template TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('sent','simulated','failed')),
  external_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sacco_sms_log_entity ON sacco_sms_delivery_log(scope, entity_id, created_at DESC);

-- 7. Allow consented fine rules on proposed live cycles once Admin enables Live Finance + Fines
DROP TRIGGER IF EXISTS circle_fine_rule_proposed_only;
CREATE TRIGGER IF NOT EXISTS circle_fine_rule_proposed_only BEFORE INSERT ON clarion_circle_fine_rules
WHEN NOT EXISTS(SELECT 1 FROM clarion_circle_cycles WHERE id=NEW.cycle_id AND status='proposed' AND environment IN ('sandbox','live'))
BEGIN SELECT RAISE(ABORT,'fine rules are part of immutable cycle proposal'); END;
