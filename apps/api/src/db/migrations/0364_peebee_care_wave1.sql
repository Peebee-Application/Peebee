-- Peebee Care Wave 1 Expansion Migration (0364)
-- Non-clinical Phase 1 expansions:
-- 1. Live Waiting-Room Queue Display tokens (zero-PII TV/tablet mode)
-- 2. Smart Waitlist & Slot Recovery
-- 3. Verified Diagnostics, Lab, Imaging, Dental & Optical Service Catalogue
-- 4. Opt-In Preventive & UNEPI Immunization Schedule Reminders
-- 5. Family & Diaspora Care Wallets (financial-only receipts, hard clinical privacy wall)

CREATE TABLE IF NOT EXISTS care_display_tokens (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  token TEXT NOT NULL UNIQUE,
  room_label TEXT NOT NULL DEFAULT 'All Rooms',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by_user_id TEXT NOT NULL,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_display_tokens_facility ON care_display_tokens(facility_id, is_active);

CREATE TABLE IF NOT EXISTS care_waitlist (
  id TEXT PRIMARY KEY,
  patient_user_id TEXT NOT NULL,
  dependant_id TEXT REFERENCES care_dependants(id),
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  affiliation_id TEXT NOT NULL REFERENCES care_affiliations(id),
  preferred_date TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'offered', 'claimed', 'expired', 'cancelled')),
  offered_slot_start TEXT,
  offered_slot_end TEXT,
  offered_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_waitlist_lookup ON care_waitlist(practitioner_id, preferred_date, status);
CREATE INDEX IF NOT EXISTS idx_care_waitlist_patient ON care_waitlist(patient_user_id, status);

CREATE TABLE IF NOT EXISTS care_facility_services (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  category TEXT NOT NULL CHECK (category IN ('laboratory', 'imaging', 'dental', 'optical', 'vaccination', 'consultation')),
  service_name TEXT NOT NULL,
  price_ugx INTEGER NOT NULL DEFAULT 0,
  is_estimate INTEGER NOT NULL DEFAULT 0,
  prep_instructions TEXT NOT NULL DEFAULT '',
  turnaround_text TEXT NOT NULL DEFAULT '',
  availability_status TEXT NOT NULL DEFAULT 'available' CHECK (availability_status IN ('available', 'reagents_out', 'equipment_maintenance', 'unavailable')),
  updated_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_facility_services_cat ON care_facility_services(category, availability_status);
CREATE INDEX IF NOT EXISTS idx_care_facility_services_fac ON care_facility_services(facility_id);

CREATE TABLE IF NOT EXISTS care_reminder_schedules (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  dependant_id TEXT REFERENCES care_dependants(id),
  schedule_type TEXT NOT NULL CHECK (schedule_type IN ('unepi_immunization', 'antenatal', 'routine_followup')),
  title TEXT NOT NULL,
  due_date TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'en',
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'sms')),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'sent', 'completed', 'dismissed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_reminders_user ON care_reminder_schedules(user_id, due_date, status);

CREATE TABLE IF NOT EXISTS care_family_wallets (
  id TEXT PRIMARY KEY,
  sponsor_user_id TEXT NOT NULL,
  beneficiary_label TEXT NOT NULL,
  beneficiary_user_id TEXT,
  dependant_id TEXT REFERENCES care_dependants(id),
  balance_ugx INTEGER NOT NULL DEFAULT 0,
  monthly_limit_ugx INTEGER NOT NULL DEFAULT 500000,
  currency TEXT NOT NULL DEFAULT 'UGX',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'closed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_family_wallets_sponsor ON care_family_wallets(sponsor_user_id, status);

CREATE TABLE IF NOT EXISTS care_family_wallet_ledger (
  id TEXT PRIMARY KEY,
  wallet_id TEXT NOT NULL REFERENCES care_family_wallets(id),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('topup', 'facility_settlement', 'refund')),
  amount_ugx INTEGER NOT NULL,
  facility_id TEXT REFERENCES care_facilities(id),
  facility_name TEXT NOT NULL DEFAULT '',
  receipt_ref TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_family_ledger_wallet ON care_family_wallet_ledger(wallet_id, created_at);
