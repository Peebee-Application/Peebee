-- 0376: Non-custodial External Loan Passbooks (multi-year tenors, grace periods,
-- pro-rated interest, dual borrower/officer attestations) plus optional grace
-- policy sidecar for internal Circle cycles.
-- Manual additive D1 migration; all API routes guard with hasTable().

CREATE TABLE IF NOT EXISTS clarion_external_loan_passbooks (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  user_id TEXT NOT NULL REFERENCES users(id),
  group_id TEXT REFERENCES clarion_groups(id),
  project_id TEXT REFERENCES clarion_projects(id),
  lender_label TEXT NOT NULL,
  external_reference TEXT,
  principal_ugx INTEGER NOT NULL CHECK(principal_ugx > 0),
  annual_interest_bps INTEGER NOT NULL CHECK(annual_interest_bps BETWEEN 0 AND 10000),
  interest_mode TEXT NOT NULL CHECK(interest_mode IN ('simple_prorated_days','simple_annual_fixed','flat_one_time')),
  tenor_days INTEGER NOT NULL CHECK(tenor_days BETWEEN 1 AND 3650),
  grace_days INTEGER NOT NULL DEFAULT 0 CHECK(grace_days >= 0 AND grace_days < tenor_days),
  installment_count INTEGER NOT NULL DEFAULT 1 CHECK(installment_count BETWEEN 1 AND 60),
  disbursed_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed_repaid','archived')),
  share_with_group_officers INTEGER NOT NULL DEFAULT 1 CHECK(share_with_group_officers IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_ext_passbooks_user
  ON clarion_external_loan_passbooks(environment, user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_clarion_ext_passbooks_group
  ON clarion_external_loan_passbooks(environment, group_id, status)
  WHERE group_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS clarion_external_loan_entries (
  id TEXT PRIMARY KEY,
  passbook_id TEXT NOT NULL REFERENCES clarion_external_loan_passbooks(id),
  submitted_by TEXT NOT NULL REFERENCES users(id),
  entry_kind TEXT NOT NULL CHECK(entry_kind IN ('principal_received','unplanned_deduction_note','repayment_claim','correction')),
  amount_ugx INTEGER NOT NULL CHECK(amount_ugx != 0),
  entry_date TEXT NOT NULL,
  receipt_reference TEXT,
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK(channel IN ('in_app','ussd','offline_sync')),
  reference_entry_id TEXT REFERENCES clarion_external_loan_entries(id),
  idempotency_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(passbook_id, submitted_by, idempotency_key),
  CHECK((entry_kind = 'correction' AND reference_entry_id IS NOT NULL) OR (entry_kind != 'correction' AND amount_ugx > 0 AND reference_entry_id IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_clarion_ext_entries_passbook
  ON clarion_external_loan_entries(passbook_id, entry_date DESC, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_clarion_ext_entries_no_update
  BEFORE UPDATE ON clarion_external_loan_entries
  BEGIN SELECT RAISE(ABORT, 'external loan entries are append-only'); END;

CREATE TRIGGER IF NOT EXISTS trg_clarion_ext_entries_no_delete
  BEFORE DELETE ON clarion_external_loan_entries
  BEGIN SELECT RAISE(ABORT, 'external loan entries are append-only'); END;

CREATE TABLE IF NOT EXISTS clarion_external_loan_attestations (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES clarion_external_loan_entries(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_role TEXT NOT NULL CHECK(actor_role IN ('borrower','group_officer')),
  decision TEXT NOT NULL CHECK(decision IN ('confirmed','disputed')),
  channel TEXT NOT NULL CHECK(channel IN ('in_app','ussd')),
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(entry_id, actor_role)
);

CREATE INDEX IF NOT EXISTS idx_clarion_ext_attestations_entry
  ON clarion_external_loan_attestations(entry_id);

CREATE TRIGGER IF NOT EXISTS trg_clarion_ext_attestations_no_update
  BEFORE UPDATE ON clarion_external_loan_attestations
  BEGIN SELECT RAISE(ABORT, 'external loan attestations are append-only'); END;

CREATE TRIGGER IF NOT EXISTS trg_clarion_ext_attestations_no_delete
  BEFORE DELETE ON clarion_external_loan_attestations
  BEGIN SELECT RAISE(ABORT, 'external loan attestations are append-only'); END;

CREATE TABLE IF NOT EXISTS clarion_circle_cycle_grace_policy (
  cycle_id TEXT PRIMARY KEY REFERENCES clarion_circle_cycles(id),
  grace_days INTEGER NOT NULL CHECK(grace_days >= 0),
  prorate_early_interest INTEGER NOT NULL DEFAULT 0 CHECK(prorate_early_interest IN (0,1))
);

CREATE TRIGGER IF NOT EXISTS trg_circle_grace_policy_proposal_only
  BEFORE INSERT ON clarion_circle_cycle_grace_policy
  WHEN NOT EXISTS(
    SELECT 1 FROM clarion_circle_cycles
    WHERE id = NEW.cycle_id AND status = 'proposed' AND loan_term_days > NEW.grace_days
  )
  BEGIN SELECT RAISE(ABORT, 'grace policy must match proposed cycle loan term'); END;

CREATE TRIGGER IF NOT EXISTS trg_circle_grace_policy_no_update
  BEFORE UPDATE ON clarion_circle_cycle_grace_policy
  BEGIN SELECT RAISE(ABORT, 'grace policy is immutable'); END;

CREATE TRIGGER IF NOT EXISTS trg_circle_grace_policy_no_delete
  BEFORE DELETE ON clarion_circle_cycle_grace_policy
  BEGIN SELECT RAISE(ABORT, 'grace policy is immutable'); END;
