-- Migration 0346: Verified live-school capability authorizations, live institutional
-- subscription entitlements & payment intents, live tuition payment rails & reversals,
-- private classroom media providers/sessions/recordings, and Classroom Connect service operations.
-- Purely additive migration. Default-off until independent two-person approval is recorded.

-- 1. Server-enforced live-school capability authorization framework
CREATE TABLE IF NOT EXISTS school_live_authorizations (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES edu_schools(id),
  environment TEXT NOT NULL CHECK(environment = 'live'),
  scope TEXT NOT NULL CHECK(scope IN (
    'sprouts',
    'foundations',
    'academy',
    'campus',
    'subscription_billing',
    'tuition_billing',
    'private_classroom',
    'classroom_recording',
    'classroom_connect'
  )),
  owner_id TEXT NOT NULL,
  institution_verification_ref TEXT NOT NULL,
  safeguarding_readiness_ref TEXT NOT NULL,
  staff_verification_ref TEXT NOT NULL,
  evidence_json TEXT NOT NULL CHECK(json_valid(evidence_json)),
  status TEXT NOT NULL CHECK(status IN ('proposed', 'approved', 'suspended', 'revoked')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
  proposed_by TEXT NOT NULL,
  proposed_at TEXT NOT NULL DEFAULT (datetime('now')),
  approved_by TEXT,
  approved_at TEXT,
  expires_at TEXT NOT NULL,
  suspended_by TEXT,
  suspended_at TEXT,
  suspend_reason TEXT,
  revoked_by TEXT,
  revoked_at TEXT,
  revoke_reason TEXT,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(approved_by IS NULL OR approved_by <> proposed_by),
  CHECK(approved_by IS NULL OR approved_by <> owner_id),
  CHECK(proposed_by <> owner_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_live_auth_active
  ON school_live_authorizations(school_id, scope)
  WHERE status IN ('proposed', 'approved', 'suspended');

CREATE INDEX IF NOT EXISTS idx_school_live_auth_lookup
  ON school_live_authorizations(school_id, environment, scope, status, expires_at);

CREATE TABLE IF NOT EXISTS school_live_authorization_audit (
  id TEXT PRIMARY KEY,
  authorization_id TEXT NOT NULL REFERENCES school_live_authorizations(id),
  school_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  revision INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_school_live_auth_audit_school
  ON school_live_authorization_audit(school_id, occurred_at DESC);

-- 2. Live institutional subscription entitlements & payment intents
CREATE TABLE IF NOT EXISTS school_subscription_entitlements (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES edu_schools(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  owner_id TEXT NOT NULL,
  contract_id TEXT NOT NULL,
  offer_id TEXT NOT NULL,
  funding_policy TEXT NOT NULL CHECK(funding_policy IN ('owner_wallet', 'institutional_rail')),
  status TEXT NOT NULL CHECK(status IN ('trial', 'active', 'grace', 'expired', 'suspended', 'cancelled')),
  current_cycle_id TEXT,
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  grace_until TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(school_id, environment, contract_id)
);

CREATE INDEX IF NOT EXISTS idx_school_sub_entitlements_school
  ON school_subscription_entitlements(school_id, environment, status, current_period_end);

CREATE TABLE IF NOT EXISTS school_subscription_payment_intents (
  id TEXT PRIMARY KEY,
  cycle_id TEXT NOT NULL,
  contract_id TEXT NOT NULL,
  school_id TEXT NOT NULL REFERENCES edu_schools(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  owner_id TEXT NOT NULL,
  cycle_revision INTEGER NOT NULL,
  amount_ugx INTEGER NOT NULL CHECK(amount_ugx >= 0),
  method TEXT NOT NULL CHECK(method IN ('wallet', 'mtn_momo', 'airtel_money', 'card', 'zero_charge')),
  provider TEXT,
  provider_ref TEXT,
  payer_phone TEXT,
  request_id TEXT NOT NULL,
  ledger_key TEXT,
  status TEXT NOT NULL CHECK(status IN ('pending', 'verified', 'failed', 'expired', 'cancelled')),
  failure_reason TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  verified_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(school_id, environment, request_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_sub_intent_verified_cycle
  ON school_subscription_payment_intents(cycle_id, environment)
  WHERE status = 'verified';

CREATE INDEX IF NOT EXISTS idx_school_sub_intent_cycle
  ON school_subscription_payment_intents(cycle_id, environment, status);

-- 3. Live tuition payment intents, receipts & authorized reversals (separate from subscriptions & educator payouts)
CREATE TABLE IF NOT EXISTS school_tuition_payment_intents (
  id TEXT PRIMARY KEY,
  obligation_id TEXT NOT NULL,
  school_id TEXT NOT NULL REFERENCES edu_schools(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  owner_id TEXT NOT NULL,
  payer_id TEXT NOT NULL,
  obligation_revision INTEGER NOT NULL,
  amount_ugx INTEGER NOT NULL CHECK(amount_ugx > 0),
  expected_balance_ugx INTEGER NOT NULL CHECK(expected_balance_ugx >= amount_ugx),
  method TEXT NOT NULL CHECK(method IN ('wallet', 'mtn_momo', 'airtel_money', 'card')),
  provider TEXT,
  provider_ref TEXT,
  payer_phone TEXT,
  request_id TEXT NOT NULL,
  ledger_key TEXT,
  receipt_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('pending', 'verified', 'failed', 'expired', 'cancelled')),
  failure_reason TEXT,
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  verified_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(payer_id, environment, request_id)
);

CREATE INDEX IF NOT EXISTS idx_school_tuition_intent_obligation
  ON school_tuition_payment_intents(obligation_id, environment, status);

CREATE TABLE IF NOT EXISTS school_tuition_live_receipts (
  id TEXT PRIMARY KEY,
  intent_id TEXT UNIQUE REFERENCES school_tuition_payment_intents(id),
  obligation_id TEXT NOT NULL,
  school_id TEXT NOT NULL REFERENCES edu_schools(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  owner_id TEXT NOT NULL,
  payer_id TEXT NOT NULL,
  obligation_revision INTEGER NOT NULL,
  amount_ugx INTEGER NOT NULL CHECK(amount_ugx > 0),
  expected_balance_ugx INTEGER NOT NULL CHECK(expected_balance_ugx >= amount_ugx),
  method TEXT NOT NULL CHECK(method IN ('wallet', 'mtn_momo', 'airtel_money', 'card')),
  provider TEXT,
  provider_ref TEXT,
  request_id TEXT NOT NULL,
  ledger_key TEXT NOT NULL UNIQUE,
  paid_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(payer_id, environment, request_id)
);

CREATE INDEX IF NOT EXISTS idx_school_tuition_live_receipts_obligation
  ON school_tuition_live_receipts(obligation_id, environment, paid_at);

CREATE TABLE IF NOT EXISTS school_tuition_live_refunds (
  id TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL REFERENCES school_tuition_live_receipts(id),
  school_id TEXT NOT NULL REFERENCES edu_schools(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  owner_id TEXT NOT NULL,
  proposed_by TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('proposed', 'approved', 'rejected')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_reason TEXT,
  ledger_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(proposed_by <> owner_id),
  CHECK(reviewed_by IS NULL OR reviewed_by <> proposed_by)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_tuition_live_refund_active
  ON school_tuition_live_refunds(receipt_id)
  WHERE status IN ('proposed', 'approved');

-- 4. Private classroom media providers, live media sessions & safe private recording grants
-- No raw provider secrets are ever stored in this table; credentials stay in Workers secrets/env.
CREATE TABLE IF NOT EXISTS school_classroom_media_providers (
  id TEXT PRIMARY KEY,
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  provider TEXT NOT NULL CHECK(provider IN ('private_cloudflare', 'licensed_education_player', 'private_conference')),
  customer_domain TEXT NOT NULL,
  signing_key_id TEXT NOT NULL,
  allowed_origins_json TEXT NOT NULL CHECK(json_valid(allowed_origins_json)),
  max_bitrate_kbps INTEGER NOT NULL DEFAULT 1500 CHECK(max_bitrate_kbps BETWEEN 128 AND 8000),
  low_bandwidth_audio_only INTEGER NOT NULL DEFAULT 1 CHECK(low_bandwidth_audio_only IN (0, 1)),
  budget_minutes_cap INTEGER NOT NULL DEFAULT 10000 CHECK(budget_minutes_cap >= 60),
  token_ttl_seconds INTEGER NOT NULL DEFAULT 180 CHECK(token_ttl_seconds BETWEEN 30 AND 300),
  status TEXT NOT NULL CHECK(status IN ('proposed', 'approved', 'suspended', 'revoked')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
  proposed_by TEXT NOT NULL,
  proposed_at TEXT NOT NULL DEFAULT (datetime('now')),
  approved_by TEXT,
  approved_at TEXT,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(approved_by IS NULL OR approved_by <> proposed_by)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_media_provider_active
  ON school_classroom_media_providers(environment, provider)
  WHERE status IN ('proposed', 'approved');

CREATE TABLE IF NOT EXISTS school_classroom_media_sessions (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  school_id TEXT NOT NULL REFERENCES edu_schools(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  provider_config_id TEXT NOT NULL REFERENCES school_classroom_media_providers(id),
  provider TEXT NOT NULL CHECK(provider IN ('private_cloudflare', 'licensed_education_player', 'private_conference')),
  provider_input_id TEXT NOT NULL,
  commissioning_id TEXT NOT NULL,
  recording_enabled INTEGER NOT NULL DEFAULT 0 CHECK(recording_enabled IN (0, 1)),
  recording_consent_verified INTEGER NOT NULL DEFAULT 0 CHECK(recording_consent_verified IN (0, 1)),
  recording_retention_days INTEGER CHECK(recording_retention_days IS NULL OR recording_retention_days BETWEEN 30 AND 1096),
  recording_delete_after TEXT,
  low_bandwidth_mode TEXT NOT NULL DEFAULT 'adaptive' CHECK(low_bandwidth_mode IN ('adaptive', 'audio_only', 'interactive_only')),
  status TEXT NOT NULL CHECK(status IN ('provisioned', 'broadcasting', 'stopped', 'revoked')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
  provisioned_by TEXT NOT NULL,
  provisioned_at TEXT NOT NULL DEFAULT (datetime('now')),
  emergency_stopped_by TEXT,
  emergency_stopped_at TEXT,
  emergency_stop_reason TEXT,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(room_id, environment)
);

CREATE TABLE IF NOT EXISTS school_classroom_recording_grants (
  id TEXT PRIMARY KEY,
  media_session_id TEXT NOT NULL REFERENCES school_classroom_media_sessions(id),
  school_id TEXT NOT NULL REFERENCES edu_schools(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  account_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('teacher', 'student')),
  status TEXT NOT NULL CHECK(status IN ('active', 'revoked', 'expired')),
  granted_by TEXT NOT NULL,
  granted_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  revoked_by TEXT,
  revoked_at TEXT,
  revoke_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_school_recording_grants_lookup
  ON school_classroom_recording_grants(media_session_id, account_id, status, expires_at);

CREATE TABLE IF NOT EXISTS school_classroom_media_audit (
  id TEXT PRIMARY KEY,
  media_session_id TEXT NOT NULL,
  school_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  action TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  detail_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(detail_json)),
  occurred_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 5. Classroom Connect commercial service operations (strictly separated from media & classroom interactions)
-- Customer-funded equipment only: Peebee never buys or holds equipment inventory.
CREATE TABLE IF NOT EXISTS school_classroom_connect_orders (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES edu_schools(id),
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  owner_id TEXT NOT NULL,
  site_ref TEXT NOT NULL,
  pathway TEXT NOT NULL CHECK(pathway IN ('existing_equipment', 'targeted_upgrade', 'full_transformation')),
  customer_funded_only INTEGER NOT NULL DEFAULT 1 CHECK(customer_funded_only = 1),
  equipment_compatibility_json TEXT NOT NULL CHECK(json_valid(equipment_compatibility_json)),
  service_quote_ugx INTEGER NOT NULL CHECK(service_quote_ugx >= 0),
  equipment_budget_estimate_ugx INTEGER NOT NULL DEFAULT 0 CHECK(equipment_budget_estimate_ugx >= 0),
  installer_account_id TEXT,
  commissioning_id TEXT,
  training_completed INTEGER NOT NULL DEFAULT 0 CHECK(training_completed IN (0, 1)),
  support_tier TEXT NOT NULL DEFAULT 'standard' CHECK(support_tier IN ('standard', 'priority', 'managed')),
  support_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK(status IN (
    'assessed',
    'quoted',
    'approved',
    'installing',
    'commissioned',
    'training',
    'active_support',
    'closed',
    'cancelled'
  )),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision >= 1),
  proposed_by TEXT NOT NULL,
  approved_by TEXT,
  approved_at TEXT,
  changed_by TEXT NOT NULL,
  changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(approved_by IS NULL OR approved_by <> proposed_by)
);

CREATE INDEX IF NOT EXISTS idx_school_connect_orders_school
  ON school_classroom_connect_orders(school_id, environment, status, created_at DESC);

CREATE TABLE IF NOT EXISTS school_classroom_connect_audit (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES school_classroom_connect_orders(id),
  school_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK(environment IN ('sandbox', 'live')),
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  revision INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL DEFAULT (datetime('now'))
);
