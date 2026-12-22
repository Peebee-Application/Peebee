-- Clarion Petitions: Uganda-first full petition lifecycle (organizer -> signer -> package -> acknowledgment -> outcome)
-- Forward-safe additive migration; Practice and Live environments are strictly isolated via `environment` column.

CREATE TABLE IF NOT EXISTS clarion_petitions (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  environment TEXT NOT NULL CHECK (environment IN ('practice', 'live')),
  status TEXT NOT NULL CHECK (status IN (
    'draft', 'collecting', 'target_reached', 'closed', 'ready',
    'submitted', 'acknowledged', 'response_received',
    'resolved', 'partly_resolved', 'declined', 'not_submitted', 'redirected'
  )),
  organizer_user_id TEXT NOT NULL,
  organizer_display_name TEXT NOT NULL,
  backup_organizer_user_id TEXT,
  backup_organizer_name TEXT,
  backup_organizer_status TEXT NOT NULL DEFAULT 'none' CHECK (backup_organizer_status IN ('none', 'invited', 'accepted', 'declined')),
  backup_register_approved INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  requested_action TEXT NOT NULL,
  authority_id TEXT,
  authority_name TEXT,
  authority_office TEXT,
  authority_status TEXT NOT NULL DEFAULT 'unresolved' CHECK (authority_status IN ('verified', 'unconfirmed', 'unresolved')),
  affected_area_code TEXT,
  affected_area_label TEXT NOT NULL,
  eligibility_mode TEXT NOT NULL DEFAULT 'open' CHECK (eligibility_mode IN ('open', 'area_restricted')),
  eligibility_area_code TEXT,
  eligibility_area_label TEXT,
  required_fields_json TEXT NOT NULL DEFAULT '["legal_name","district","municipality","ward","village","landmark","phone"]',
  legal_format_profile_id TEXT NOT NULL DEFAULT 'ug-local-council-unconfirmed',
  target_signatures INTEGER,
  deadline_at TEXT,
  planned_submission_at TEXT,
  missed_handover_notified_at TEXT,
  current_version_id TEXT NOT NULL,
  current_version_number INTEGER NOT NULL DEFAULT 1,
  policy_version_snapshot_json TEXT NOT NULL DEFAULT '{}',
  cover_url TEXT NOT NULL DEFAULT '/clarion/streetlights.webp',
  outcome_summary TEXT,
  follow_up_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_petitions_env_status ON clarion_petitions (environment, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_clarion_petitions_organizer ON clarion_petitions (organizer_user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_clarion_petitions_backup ON clarion_petitions (backup_organizer_user_id);

CREATE TABLE IF NOT EXISTS clarion_petition_versions (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  requested_action TEXT NOT NULL,
  authority_name TEXT,
  authority_office TEXT,
  authority_status TEXT NOT NULL DEFAULT 'unresolved',
  eligibility_area_code TEXT,
  eligibility_area_label TEXT,
  required_fields_json TEXT NOT NULL,
  data_disclosure_notice TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  change_reason TEXT,
  requires_reconsent INTEGER NOT NULL DEFAULT 0,
  created_by_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (petition_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_clarion_petition_versions_pid ON clarion_petition_versions (petition_id, version_number DESC);

CREATE TABLE IF NOT EXISTS clarion_petition_evidence (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  uploaded_by_user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('photo', 'document')),
  storage_key TEXT,
  mime_type TEXT,
  byte_size INTEGER,
  public_url TEXT,
  privacy_reviewed INTEGER NOT NULL DEFAULT 0,
  moderation_status TEXT NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending', 'approved', 'rejected', 'redacted')),
  moderation_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_petition_evidence_pid ON clarion_petition_evidence (petition_id, moderation_status);

CREATE TABLE IF NOT EXISTS clarion_petition_signatures (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES clarion_petition_versions(id),
  version_number INTEGER NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('practice', 'live')),
  signer_ref TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT,
  user_id TEXT,
  is_guest INTEGER NOT NULL DEFAULT 0,
  legal_name TEXT NOT NULL,
  address_district_code TEXT NOT NULL,
  address_district_name TEXT NOT NULL,
  address_municipality_code TEXT,
  address_municipality_name TEXT,
  address_ward TEXT,
  address_village TEXT,
  address_landmark TEXT,
  address_street TEXT,
  phone_e164 TEXT NOT NULL,
  phone_hash TEXT NOT NULL,
  phone_status TEXT NOT NULL CHECK (phone_status IN ('unconfirmed', 'phone_confirmed', 'assisted_review')),
  identity_status TEXT NOT NULL DEFAULT 'self_declared' CHECK (identity_status IN ('self_declared', 'independently_verified')),
  residency_status TEXT NOT NULL CHECK (residency_status IN ('self_declared', 'independently_verified', 'review_pending', 'ineligible_area')),
  signature_state TEXT NOT NULL CHECK (signature_state IN ('eligible', 'pending_review', 'ineligible', 'withdrawn', 'superseded_reconsent_required')),
  duplicate_flag INTEGER NOT NULL DEFAULT 0,
  duplicate_reason TEXT,
  assisted_verification INTEGER NOT NULL DEFAULT 0,
  assisted_note TEXT,
  consent_assent INTEGER NOT NULL DEFAULT 0,
  consent_disclosure INTEGER NOT NULL DEFAULT 0,
  consent_scope_json TEXT NOT NULL,
  consent_recipient TEXT NOT NULL,
  consent_text_hash TEXT NOT NULL,
  receipt_token_hash TEXT NOT NULL,
  eligible_at TEXT,
  withdrawn_at TEXT,
  withdrawal_reason TEXT,
  submitted_in_package_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (petition_id, version_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_clarion_petition_sigs_pid_state ON clarion_petition_signatures (petition_id, signature_state);
CREATE INDEX IF NOT EXISTS idx_clarion_petition_sigs_phone ON clarion_petition_signatures (petition_id, phone_hash);
CREATE INDEX IF NOT EXISTS idx_clarion_petition_sigs_user ON clarion_petition_signatures (user_id, petition_id);

CREATE TABLE IF NOT EXISTS clarion_petition_signature_amendments (
  id TEXT PRIMARY KEY,
  signature_id TEXT NOT NULL REFERENCES clarion_petition_signatures(id) ON DELETE CASCADE,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  package_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('correction', 'withdrawal', 'reconsent', 'appeal')),
  post_submission INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL DEFAULT '{}',
  reason TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('signer', 'organizer', 'admin')),
  actor_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_petition_amendments_sig ON clarion_petition_signature_amendments (signature_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clarion_petition_amendments_pid ON clarion_petition_signature_amendments (petition_id, created_at DESC);

CREATE TABLE IF NOT EXISTS clarion_petition_reviews (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  signature_id TEXT REFERENCES clarion_petition_signatures(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('duplicate_flag', 'shared_phone', 'assisted_verification', 'residency_check', 'appeal', 'evidence_privacy', 'backup_handover')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'more_info_needed')),
  reason TEXT NOT NULL,
  decision_note TEXT,
  decided_by_user_id TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_petition_reviews_status ON clarion_petition_reviews (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clarion_petition_reviews_pid ON clarion_petition_reviews (petition_id, status);

CREATE TABLE IF NOT EXISTS clarion_petition_packages (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  version_id TEXT NOT NULL REFERENCES clarion_petition_versions(id),
  version_number INTEGER NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('practice', 'live')),
  package_kind TEXT NOT NULL CHECK (package_kind IN ('public_summary', 'restricted_register')),
  package_code TEXT NOT NULL UNIQUE,
  is_practice_sample INTEGER NOT NULL DEFAULT 0,
  legal_format_profile_id TEXT NOT NULL,
  legal_format_confirmed INTEGER NOT NULL DEFAULT 0,
  eligible_count INTEGER NOT NULL DEFAULT 0,
  pending_count INTEGER NOT NULL DEFAULT 0,
  withdrawn_count INTEGER NOT NULL DEFAULT 0,
  integrity_sha256 TEXT NOT NULL,
  manifest_json TEXT NOT NULL DEFAULT '{}',
  generated_by_user_id TEXT NOT NULL,
  generated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_petition_packages_pid ON clarion_petition_packages (petition_id, generated_at DESC);

CREATE TABLE IF NOT EXISTS clarion_petition_submissions (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  package_id TEXT NOT NULL REFERENCES clarion_petition_packages(id),
  version_id TEXT NOT NULL REFERENCES clarion_petition_versions(id),
  recipient_authority_name TEXT NOT NULL,
  recipient_office TEXT,
  channel TEXT NOT NULL CHECK (channel IN ('in_person', 'official_portal', 'registered_mail', 'email_and_physical', 'practice_simulation')),
  submitted_at TEXT NOT NULL,
  submitted_by_user_id TEXT NOT NULL,
  provenance_note TEXT,
  acknowledgment_status TEXT NOT NULL DEFAULT 'awaiting' CHECK (acknowledgment_status IN ('awaiting', 'acknowledged', 'redirected')),
  acknowledgment_proof_type TEXT CHECK (acknowledgment_proof_type IN ('stamped_copy', 'case_reference', 'official_reply')),
  acknowledgment_reference TEXT,
  acknowledgment_note TEXT,
  acknowledged_at TEXT,
  redirected_to_authority TEXT,
  redirected_to_office TEXT,
  redirection_requires_reconsent INTEGER NOT NULL DEFAULT 0,
  redirection_reconsent_completed INTEGER NOT NULL DEFAULT 0,
  response_summary TEXT,
  outcome_status TEXT CHECK (outcome_status IN ('resolved', 'partly_resolved', 'declined')),
  follow_up_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_petition_submissions_pid ON clarion_petition_submissions (petition_id, created_at DESC);

CREATE TABLE IF NOT EXISTS clarion_petition_timeline (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'organizer', 'admin')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_petition_timeline_pid ON clarion_petition_timeline (petition_id, created_at DESC);

CREATE TABLE IF NOT EXISTS clarion_petition_audit_log (
  id TEXT PRIMARY KEY,
  petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
  actor_user_id TEXT,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  purpose TEXT,
  ip_hash TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_petition_audit_pid ON clarion_petition_audit_log (petition_id, created_at DESC);

CREATE TABLE IF NOT EXISTS clarion_user_addresses (
  user_id TEXT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  district_code TEXT NOT NULL,
  district_name TEXT NOT NULL,
  municipality_code TEXT,
  municipality_name TEXT,
  ward TEXT,
  village TEXT,
  landmark TEXT,
  street_address TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pet_signature_user_version_eligible ON clarion_petition_signatures(petition_id,version_id,user_id) WHERE signature_state='eligible' AND user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_pet_signature_phone_name_version_eligible ON clarion_petition_signatures(petition_id,version_id,phone_hash,lower(trim(legal_name))) WHERE signature_state='eligible';
CREATE UNIQUE INDEX IF NOT EXISTS idx_pet_submission_package_once ON clarion_petition_submissions(package_id);
CREATE TRIGGER IF NOT EXISTS trg_pet_signature_insert_guard BEFORE INSERT ON clarion_petition_signatures WHEN NEW.request_hash IS NOT NULL
BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM clarion_petitions p JOIN clarion_petition_versions v ON v.id=p.current_version_id WHERE p.id=NEW.petition_id AND p.current_version_id=NEW.version_id AND v.content_hash=NEW.consent_text_hash AND p.status IN ('collecting','target_reached')) THEN RAISE(ABORT,'petition_version_or_state_changed') END;
 SELECT CASE WHEN NEW.signature_state='eligible' AND EXISTS(SELECT 1 FROM clarion_petition_signatures s WHERE s.petition_id=NEW.petition_id AND s.version_id=NEW.version_id AND s.signature_state!='withdrawn' AND (s.phone_hash=NEW.phone_hash OR (NEW.user_id IS NOT NULL AND s.user_id=NEW.user_id))) THEN RAISE(ABORT,'petition_duplicate_review_required') END;
END;
CREATE TRIGGER IF NOT EXISTS trg_pet_signature_active_review_guard BEFORE UPDATE OF signature_state,version_id ON clarion_petition_signatures WHEN NEW.signature_state='eligible' AND OLD.signature_state!='eligible'
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM clarion_petitions p WHERE p.id=NEW.petition_id AND p.current_version_id=NEW.version_id AND p.status IN ('collecting','target_reached')) THEN RAISE(ABORT,'petition_version_or_state_changed') END;
END;

-- Private in-app notices: delivery means the addressed account can view the
-- notice, never that SMS/push or an authority received anything.
CREATE TABLE IF NOT EXISTS clarion_petition_notices (
 id TEXT PRIMARY KEY,
 petition_id TEXT NOT NULL REFERENCES clarion_petitions(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK (environment IN ('practice','live')),
 kind TEXT NOT NULL,
 title TEXT NOT NULL,
 body TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_petition_notices_user ON clarion_petition_notices(user_id,environment,read_at,created_at DESC);

-- Closure time and data retention are independent of mutable updated_at. A
-- terminal case's counts survive removal of its restricted personal records.
CREATE TABLE IF NOT EXISTS clarion_petition_retention (
 petition_id TEXT PRIMARY KEY REFERENCES clarion_petitions(id) ON DELETE CASCADE,
 closed_at TEXT NOT NULL,
 due_at TEXT NOT NULL,
 hold_reason TEXT,
 counts_json TEXT,
 purged_at TEXT,
 purged_by_user_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_petition_retention_due ON clarion_petition_retention(due_at,purged_at);
