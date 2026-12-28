-- Peebee Care: Phase 1 (Directory, Onboarding, Scheduling, Appointments, Queues, Subscriptions)
-- and Phase 2 (Clinical Intake, Remote Consultations, Prescriptions, Pharmacy, Insurance - gated OFF by default)

CREATE TABLE IF NOT EXISTS care_facilities (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  facility_type TEXT NOT NULL CHECK (facility_type IN ('hospital', 'clinic', 'consulting_room')),
  license_number TEXT NOT NULL,
  licensing_body TEXT NOT NULL DEFAULT 'UMDPC',
  license_expires_at TEXT,
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'suspended', 'expired', 'rejected')),
  verified_by_user_id TEXT,
  verified_at TEXT,
  district TEXT NOT NULL DEFAULT 'Kampala',
  area TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  latitude REAL,
  longitude REAL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  operating_hours_json TEXT NOT NULL DEFAULT '{}',
  service_categories_json TEXT NOT NULL DEFAULT '[]',
  accessibility_notes TEXT NOT NULL DEFAULT '',
  subscription_plan_code TEXT NOT NULL DEFAULT 'free_listing',
  subscription_status TEXT NOT NULL DEFAULT 'active' CHECK (subscription_status IN ('trial', 'active', 'grace_period', 'expired', 'cancelled')),
  subscription_expires_at TEXT,
  grace_ends_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_facility_staff (
  id TEXT PRIMARY KEY,
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  user_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('facility_admin', 'receptionist', 'coordinator', 'pharmacist')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended')),
  invited_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(facility_id, user_id)
);

CREATE TABLE IF NOT EXISTS care_practitioners (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  photo_url TEXT NOT NULL DEFAULT '',
  registration_number TEXT NOT NULL,
  licensing_body TEXT NOT NULL DEFAULT 'UMDPC',
  license_expires_at TEXT,
  qualifications TEXT NOT NULL DEFAULT '',
  specialties_json TEXT NOT NULL DEFAULT '[]',
  languages_json TEXT NOT NULL DEFAULT '["English"]',
  practitioner_type TEXT NOT NULL DEFAULT 'independent' CHECK (practitioner_type IN ('hospital_doctor', 'visiting_doctor', 'independent')),
  bio TEXT NOT NULL DEFAULT '',
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'suspended', 'expired', 'rejected')),
  verified_by_user_id TEXT,
  verified_at TEXT,
  subscription_plan_code TEXT NOT NULL DEFAULT 'free_listing',
  subscription_status TEXT NOT NULL DEFAULT 'active' CHECK (subscription_status IN ('trial', 'active', 'grace_period', 'expired', 'cancelled')),
  subscription_expires_at TEXT,
  grace_ends_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_affiliations (
  id TEXT PRIMARY KEY,
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  affiliation_type TEXT NOT NULL DEFAULT 'staff' CHECK (affiliation_type IN ('staff', 'visiting', 'independent_room')),
  consultation_fee_ugx INTEGER NOT NULL DEFAULT 0,
  is_facility_estimate INTEGER NOT NULL DEFAULT 0,
  accepted_payment_methods_json TEXT NOT NULL DEFAULT '["cash","momo"]',
  booking_policy_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended', 'ended')),
  approved_by_facility_at TEXT,
  approved_by_admin_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(practitioner_id, facility_id)
);

CREATE TABLE IF NOT EXISTS care_schedules (
  id TEXT PRIMARY KEY,
  affiliation_id TEXT NOT NULL REFERENCES care_affiliations(id),
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  slot_duration_minutes INTEGER NOT NULL DEFAULT 30,
  break_start TEXT,
  break_end TEXT,
  max_patients_per_slot INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_schedule_exceptions (
  id TEXT PRIMARY KEY,
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  facility_id TEXT REFERENCES care_facilities(id),
  exception_date TEXT NOT NULL,
  exception_type TEXT NOT NULL CHECK (exception_type IN ('leave', 'holiday', 'override')),
  start_time TEXT,
  end_time TEXT,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_dependants (
  id TEXT PRIMARY KEY,
  guardian_user_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'child',
  date_of_birth TEXT,
  gender TEXT,
  consent_confirmed INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_appointments (
  id TEXT PRIMARY KEY,
  booking_ref TEXT NOT NULL UNIQUE,
  patient_user_id TEXT NOT NULL,
  dependant_id TEXT REFERENCES care_dependants(id),
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  affiliation_id TEXT NOT NULL REFERENCES care_affiliations(id),
  appointment_date TEXT NOT NULL,
  slot_start TEXT NOT NULL,
  slot_end TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Africa/Kampala',
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'rescheduled', 'checked_in', 'called', 'in_consultation', 'completed', 'cancelled', 'no_show')),
  confirmed_by_user_id TEXT,
  confirmed_at TEXT,
  estimated_wait_minutes INTEGER NOT NULL DEFAULT 15,
  delay_minutes INTEGER NOT NULL DEFAULT 0,
  delay_reason TEXT NOT NULL DEFAULT '',
  arrival_instructions TEXT NOT NULL DEFAULT '',
  cancellation_reason TEXT NOT NULL DEFAULT '',
  cancelled_by_role TEXT,
  fee_ugx INTEGER NOT NULL DEFAULT 0,
  is_walk_in INTEGER NOT NULL DEFAULT 0,
  priority_level TEXT NOT NULL DEFAULT 'routine' CHECK (priority_level IN ('routine', 'urgent', 'emergency_triage')),
  priority_assigned_by_user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_care_appointments_patient ON care_appointments(patient_user_id, appointment_date);
CREATE INDEX IF NOT EXISTS idx_care_appointments_practitioner_slot ON care_appointments(practitioner_id, appointment_date, slot_start);
CREATE INDEX IF NOT EXISTS idx_care_appointments_facility_date ON care_appointments(facility_id, appointment_date);

CREATE TABLE IF NOT EXISTS care_queue_entries (
  id TEXT PRIMARY KEY,
  appointment_id TEXT NOT NULL UNIQUE REFERENCES care_appointments(id),
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  queue_date TEXT NOT NULL,
  ticket_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'called', 'attending', 'completed', 'skipped', 'no_show')),
  priority_rank INTEGER NOT NULL DEFAULT 0,
  checked_in_at TEXT NOT NULL DEFAULT (datetime('now')),
  called_at TEXT,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS care_notifications (
  id TEXT PRIMARY KEY,
  recipient_user_id TEXT NOT NULL,
  appointment_id TEXT,
  channel TEXT NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'sms', 'ussd')),
  notification_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  discreet_ref TEXT,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('queued', 'sent', 'failed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_subscription_plans (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('practitioner', 'facility', 'both')),
  monthly_fee_ugx INTEGER NOT NULL DEFAULT 0,
  sms_allowance INTEGER NOT NULL DEFAULT 0,
  additional_sms_fee_ugx INTEGER NOT NULL DEFAULT 50,
  max_staff_seats INTEGER NOT NULL DEFAULT 1,
  max_doctors INTEGER NOT NULL DEFAULT 1,
  features_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO care_subscription_plans (id, code, name, target_type, monthly_fee_ugx, sms_allowance, additional_sms_fee_ugx, max_staff_seats, max_doctors, features_json) VALUES
  ('plan_free', 'free_listing', 'Free Verified Listing', 'both', 0, 20, 50, 1, 1, '["verified_directory","basic_booking"]'),
  ('plan_ind', 'independent', 'Independent Practitioner', 'practitioner', 40000, 150, 45, 2, 1, '["verified_directory","smart_scheduling","queue_desk","sms_reminders"]'),
  ('plan_clinic', 'clinic', 'Clinic Package', 'facility', 90000, 500, 40, 5, 10, '["multi_doctor_calendar","queue_desk","walk_in_mgmt","analytics"]'),
  ('plan_hosp', 'hospital', 'Hospital Package', 'facility', 250000, 2000, 35, 25, 100, '["multi_doctor_calendar","queue_desk","walk_in_mgmt","analytics","branded_booking"]');

CREATE TABLE IF NOT EXISTS care_subscription_invoices (
  id TEXT PRIMARY KEY,
  subscriber_type TEXT NOT NULL CHECK (subscriber_type IN ('practitioner', 'facility')),
  subscriber_id TEXT NOT NULL,
  plan_code TEXT NOT NULL,
  amount_ugx INTEGER NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'overdue', 'cancelled')),
  receipt_ref TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_verification_history (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('facility', 'practitioner', 'affiliation', 'pharmacy', 'insurer')),
  entity_id TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_incidents (
  id TEXT PRIMARY KEY,
  reporter_user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved', 'closed')),
  assigned_admin_id TEXT,
  resolution_notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================================
-- PHASE 2: CLINICAL, PRESCRIPTIONS, PHARMACY, INSURANCE (Gated OFF in prod)
-- ============================================================================

CREATE TABLE IF NOT EXISTS care_clinical_consents (
  id TEXT PRIMARY KEY,
  patient_user_id TEXT NOT NULL,
  practitioner_id TEXT,
  facility_id TEXT,
  scope TEXT NOT NULL CHECK (scope IN ('intake', 'records', 'remote_consult', 'pharmacy', 'insurance')),
  granted_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked'))
);

CREATE TABLE IF NOT EXISTS care_clinical_encounters (
  id TEXT PRIMARY KEY,
  appointment_id TEXT REFERENCES care_appointments(id),
  patient_user_id TEXT NOT NULL,
  dependant_id TEXT REFERENCES care_dependants(id),
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  encounter_type TEXT NOT NULL DEFAULT 'in_person' CHECK (encounter_type IN ('in_person', 'remote_video', 'remote_audio', 'remote_chat')),
  status TEXT NOT NULL DEFAULT 'intake_pending' CHECK (status IN ('intake_pending', 'in_progress', 'completed', 'referred')),
  chief_complaint TEXT NOT NULL DEFAULT '',
  symptoms_json TEXT NOT NULL DEFAULT '[]',
  allergies_json TEXT NOT NULL DEFAULT '[]',
  medications_json TEXT NOT NULL DEFAULT '[]',
  prior_treatments TEXT NOT NULL DEFAULT '',
  clinical_notes_encrypted TEXT NOT NULL DEFAULT '',
  clinician_signed_at TEXT,
  is_synthetic_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_clinical_access_logs (
  id TEXT PRIMARY KEY,
  encounter_id TEXT NOT NULL REFERENCES care_clinical_encounters(id),
  actor_user_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('view', 'create', 'amend', 'export')),
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_prescriptions (
  id TEXT PRIMARY KEY,
  rx_ref TEXT NOT NULL UNIQUE,
  encounter_id TEXT NOT NULL REFERENCES care_clinical_encounters(id),
  patient_user_id TEXT NOT NULL,
  practitioner_id TEXT NOT NULL REFERENCES care_practitioners(id),
  prescriber_reg_number TEXT NOT NULL,
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  medications_json TEXT NOT NULL DEFAULT '[]',
  instructions TEXT NOT NULL DEFAULT '',
  limitations TEXT NOT NULL DEFAULT '',
  valid_until TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'partially_dispensed', 'dispensed', 'cancelled', 'expired')),
  discreet_sms_code TEXT NOT NULL,
  is_synthetic_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_pharmacy_fulfillments (
  id TEXT PRIMARY KEY,
  prescription_id TEXT NOT NULL REFERENCES care_prescriptions(id),
  pharmacy_store_id TEXT NOT NULL,
  pharmacist_user_id TEXT NOT NULL,
  nda_license_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'partial', 'fulfilled', 'flagged')),
  supplied_items_json TEXT NOT NULL DEFAULT '[]',
  prescriber_flag_note TEXT NOT NULL DEFAULT '',
  fulfilled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_insurers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  ira_license_number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_insurance_policies (
  id TEXT PRIMARY KEY,
  insurer_id TEXT NOT NULL REFERENCES care_insurers(id),
  employer_name TEXT NOT NULL DEFAULT '',
  policy_number TEXT NOT NULL UNIQUE,
  beneficiary_user_id TEXT NOT NULL,
  dependant_id TEXT REFERENCES care_dependants(id),
  coverage_limits_json TEXT NOT NULL DEFAULT '{}',
  exclusions_json TEXT NOT NULL DEFAULT '[]',
  copay_percent INTEGER NOT NULL DEFAULT 20,
  valid_from TEXT NOT NULL,
  valid_until TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS care_insurance_claims (
  id TEXT PRIMARY KEY,
  claim_ref TEXT NOT NULL UNIQUE,
  policy_id TEXT NOT NULL REFERENCES care_insurance_policies(id),
  insurer_id TEXT NOT NULL REFERENCES care_insurers(id),
  encounter_id TEXT NOT NULL REFERENCES care_clinical_encounters(id),
  facility_id TEXT NOT NULL REFERENCES care_facilities(id),
  total_amount_ugx INTEGER NOT NULL DEFAULT 0,
  insurer_covered_ugx INTEGER NOT NULL DEFAULT 0,
  patient_copay_ugx INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted', 'preauthorized', 'approved', 'rejected', 'paid', 'appealed')),
  rejection_reason TEXT NOT NULL DEFAULT '',
  is_synthetic_sandbox INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
