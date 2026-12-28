-- Peebee Care Completion Migration (0363)
-- Additive Phase 1 indexes and Phase 2 clinical attachments, referrals,
-- prescription amendment history, and USSD session support.
-- Safe to apply after 0362_peebee_care.sql; idempotent with IF NOT EXISTS.

CREATE INDEX IF NOT EXISTS idx_care_affiliations_facility ON care_affiliations(facility_id, status);
CREATE INDEX IF NOT EXISTS idx_care_schedules_lookup ON care_schedules(practitioner_id, facility_id, day_of_week, is_active);
CREATE INDEX IF NOT EXISTS idx_care_queue_facility_date ON care_queue_entries(facility_id, queue_date, status);
CREATE INDEX IF NOT EXISTS idx_care_notifications_recipient ON care_notifications(recipient_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_care_encounters_patient ON care_clinical_encounters(patient_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_care_prescriptions_patient ON care_prescriptions(patient_user_id, status);
CREATE INDEX IF NOT EXISTS idx_care_policies_beneficiary ON care_insurance_policies(beneficiary_user_id, status);

CREATE TABLE IF NOT EXISTS care_clinical_attachments (
  id TEXT PRIMARY KEY,
  encounter_id TEXT NOT NULL REFERENCES care_clinical_encounters(id),
  patient_user_id TEXT NOT NULL,
  uploaded_by_user_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_synthetic_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_referrals (
  id TEXT PRIMARY KEY,
  referral_ref TEXT NOT NULL UNIQUE,
  encounter_id TEXT NOT NULL REFERENCES care_clinical_encounters(id),
  patient_user_id TEXT NOT NULL,
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  from_facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  target_facility_name TEXT NOT NULL,
  referral_type TEXT NOT NULL CHECK (referral_type IN ('specialist', 'laboratory', 'imaging', 'hospital_admission', 'urgent_care')),
  clinical_summary_encrypted TEXT NOT NULL DEFAULT '',
  urgency TEXT NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine', 'urgent', 'emergency')),
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'accepted', 'completed', 'cancelled')),
  is_synthetic_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_prescription_amendments (
  id TEXT PRIMARY KEY,
  prescription_id TEXT NOT NULL REFERENCES care_prescriptions(id),
  amended_by_practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  previous_medications_json TEXT NOT NULL,
  new_medications_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_ussd_sessions (
  id TEXT PRIMARY KEY,
  session_code TEXT NOT NULL UNIQUE,
  phone_hash TEXT NOT NULL,
  user_id TEXT,
  current_step TEXT NOT NULL DEFAULT 'menu',
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
