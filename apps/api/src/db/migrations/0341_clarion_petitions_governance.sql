-- Clarion Petitions governance completion:
-- 1. Mandatory two-person restricted-register export/disclosure approval & revocation
-- 2. Post-submission authority correction/withdrawal request tracking
-- 3. Staff-reviewed authority directory addition requests
-- 4. Lawful petition moderation & abuse reporting
-- Forward-safe additive migration; Practice and Live remain strictly isolated.

CREATE TABLE IF NOT EXISTS clarion_petition_export_requests (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  package_id TEXT NOT NULL REFERENCES clarion_petition_packages(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES clarion_petition_versions(id),
  version_hash TEXT NOT NULL,
  package_hash TEXT NOT NULL,
  recipient_authority_name TEXT NOT NULL,
  recipient_office TEXT,
  purpose TEXT NOT NULL,
  field_scope_json TEXT NOT NULL DEFAULT '[]',
  consent_snapshot_hash TEXT NOT NULL,
  requested_by_user_id TEXT NOT NULL,
  requested_by_role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN (
    'pending_approval', 'approved', 'rejected', 'invalidated', 'revoked', 'expired'
  )),
  approved_by_user_id TEXT,
  approved_by_role TEXT,
  decision_note TEXT,
  decided_at TEXT,
  expires_at TEXT,
  revoked_at TEXT,
  revoked_by_user_id TEXT,
  revocation_reason TEXT,
  download_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_pet_export_req_pid_status ON clarion_petition_export_requests (petition_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pet_export_req_pkg ON clarion_petition_export_requests (package_id, status);

CREATE TABLE IF NOT EXISTS clarion_petition_post_submission_requests (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  submission_id TEXT NOT NULL REFERENCES clarion_petition_submissions(id) ON DELETE CASCADE,
  signature_id TEXT NOT NULL REFERENCES clarion_petition_signatures(id) ON DELETE CASCADE,
  amendment_id TEXT NOT NULL REFERENCES clarion_petition_signature_amendments(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('correction', 'withdrawal')),
  recipient_authority_name TEXT NOT NULL,
  recipient_office TEXT,
  verified_procedure TEXT NOT NULL,
  minimum_disclosure_summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN (
    'pending_review', 'approved_for_dispatch', 'dispatched_manually',
    'acknowledged_by_authority', 'declined_by_authority', 'unresolved'
  )),
  prepared_by_user_id TEXT,
  reviewed_by_user_id TEXT,
  review_note TEXT,
  authority_reference TEXT,
  disposition_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_pet_post_sub_req_pid ON clarion_petition_post_submission_requests (petition_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pet_post_sub_req_sig ON clarion_petition_post_submission_requests (signature_id, created_at DESC);

CREATE TABLE IF NOT EXISTS clarion_petition_authority_requests (
  id TEXT PRIMARY KEY,
  petition_id TEXT REFERENCES clarion_petitions(id) ON DELETE SET NULL,
  requested_by_user_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('practice', 'live')),
  authority_name TEXT NOT NULL,
  office TEXT,
  area_code TEXT,
  area_label TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'municipal' CHECK (level IN ('municipal', 'district', 'ministry', 'parliament', 'agency')),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by_user_id TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_pet_auth_req_status ON clarion_petition_authority_requests (status, created_at DESC);

CREATE TABLE IF NOT EXISTS clarion_petition_reports (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  reporter_user_id TEXT,
  category TEXT NOT NULL CHECK (category IN (
    'privacy_leak', 'impersonation', 'misleading_claim', 'unsafe_attachment', 'abuse', 'other'
  )),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'dismissed', 'action_taken')),
  reviewed_by_user_id TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_pet_reports_status ON clarion_petition_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pet_reports_pid ON clarion_petition_reports (petition_id, created_at DESC);
