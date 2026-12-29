-- Peebee Care Wave 2 & Wave 3 Foundations Migration (0365)
-- All clinical, vault, home-nursing, and chronic refill workflows are
-- server-gated OFF in production by default until regulatory approvals land.

CREATE TABLE IF NOT EXISTS care_vault_documents (
  id TEXT PRIMARY KEY,
  patient_user_id TEXT NOT NULL,
  dependant_id TEXT REFERENCES care_dependants(id),
  document_type TEXT NOT NULL CHECK (document_type IN ('lab_result', 'imaging', 'vaccination_card', 'allergy_card', 'discharge_summary', 'other')),
  title TEXT NOT NULL,
  issuer_name TEXT NOT NULL DEFAULT '',
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  issued_date TEXT,
  is_synthetic_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_vault_docs_patient ON care_vault_documents(patient_user_id, document_type);

CREATE TABLE IF NOT EXISTS care_share_grants (
  id TEXT PRIMARY KEY,
  pass_code TEXT NOT NULL UNIQUE,
  patient_user_id TEXT NOT NULL,
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  scopes_json TEXT NOT NULL DEFAULT '["lab_result","allergy_card"]',
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  is_synthetic_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_share_grants_patient ON care_share_grants(patient_user_id, status);

CREATE TABLE IF NOT EXISTS care_vault_access_logs (
  id TEXT PRIMARY KEY,
  share_grant_id TEXT REFERENCES care_share_grants(id),
  document_id TEXT REFERENCES care_vault_documents(id),
  patient_user_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL CHECK (action IN ('upload', 'view_shared', 'revoke')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_vault_logs_patient ON care_vault_access_logs(patient_user_id, created_at);

CREATE TABLE IF NOT EXISTS care_home_visits (
  id TEXT PRIMARY KEY,
  visit_ref TEXT NOT NULL UNIQUE,
  patient_user_id TEXT NOT NULL,
  dependant_id TEXT REFERENCES care_dependants(id),
  clinician_user_id TEXT NOT NULL,
  clinician_council TEXT NOT NULL DEFAULT 'UNMC' CHECK (clinician_council IN ('UNMC', 'AHPC', 'UMDPC')),
  clinician_license_number TEXT NOT NULL,
  supervising_facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  service_scope TEXT NOT NULL CHECK (service_scope IN ('wound_care', 'vitals_monitoring', 'postnatal_check', 'physiotherapy', 'medication_adherence')),
  scheduled_date TEXT NOT NULL,
  scheduled_time TEXT NOT NULL,
  address_text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'checked_in', 'completed', 'cancelled', 'escalated')),
  checked_in_lat REAL,
  checked_in_lng REAL,
  checked_in_at TEXT,
  completed_at TEXT,
  is_synthetic_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_home_visits_patient ON care_home_visits(patient_user_id, scheduled_date);

CREATE TABLE IF NOT EXISTS care_refill_plans (
  id TEXT PRIMARY KEY,
  plan_ref TEXT NOT NULL UNIQUE,
  prescription_id TEXT NOT NULL REFERENCES care_prescriptions(id),
  patient_user_id TEXT NOT NULL,
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  pharmacy_store_id TEXT NOT NULL,
  nda_license_number TEXT NOT NULL,
  interval_days INTEGER NOT NULL DEFAULT 30,
  total_authorized_refills INTEGER NOT NULL CHECK (total_authorized_refills BETWEEN 1 AND 12),
  remaining_refills INTEGER NOT NULL CHECK (remaining_refills >= 0),
  next_refill_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'exhausted', 'paused', 'cancelled')),
  is_synthetic_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_refill_plans_patient ON care_refill_plans(patient_user_id, status);
