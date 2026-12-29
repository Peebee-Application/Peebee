-- Universal Send for Clearance / Sponsored Pay across all Peebee modes:
-- Lists, Buy, Eat, Ride, Spaces, Learn, Care Prescriptions, Care Lab Tests, and Care Appointments.
-- Allows any user (e.g. a student or elderly parent) to send a shopping list, order, ride,
-- booking, course, or medical fee requirement to another Peebee account holder for clearance & payment.

CREATE TABLE IF NOT EXISTS clearance_requests (
  id TEXT PRIMARY KEY,
  requester_user_id TEXT NOT NULL,
  payer_user_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN (
    'list',
    'buy',
    'eat',
    'ride',
    'spaces',
    'learn',
    'care_prescription',
    'care_lab_test',
    'care_appointment'
  )),
  title TEXT NOT NULL,
  note TEXT,
  amount_ugx INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'UGX',
  list_id TEXT,
  order_id TEXT,
  entity_type TEXT,
  entity_id TEXT,
  merchant_or_facility_name TEXT,
  delivery_address TEXT,
  items_json TEXT NOT NULL DEFAULT '[]',
  is_medical_private INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'declined', 'cancelled', 'expired')),
  paid_source TEXT,
  paid_source_id TEXT,
  receipt_ref TEXT,
  decline_reason TEXT,
  expires_at TEXT NOT NULL,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clearance_req_payer ON clearance_requests(payer_user_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_clearance_req_requester ON clearance_requests(requester_user_id, status, created_at);
