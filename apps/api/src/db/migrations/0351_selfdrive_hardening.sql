-- Self-drive end-to-end hardening (SD-01..SD-06):
-- 1. World-scoped rental_listings composite PK (vehicle_id, environment) preserving all rows.
-- 2. Immutable funding, idempotency, quote consent, overtime grace, and custody/settlement columns on rentals.
-- 3. Two-party inspection attestation, evidence version, and photo integrity metadata.
-- 4. Renter driving permit & DOB verification fields on selfdrive_renter_kyc.
-- 5. Durable rental_events audit log and rental_extensions table.

CREATE TABLE IF NOT EXISTS rental_listings_v2 (
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  daily_price INTEGER NOT NULL,
  deposit_amount INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  hourly_enabled INTEGER NOT NULL DEFAULT 1,
  half_day_enabled INTEGER NOT NULL DEFAULT 1,
  full_day_enabled INTEGER NOT NULL DEFAULT 1,
  pickup_area TEXT,
  pickup_address TEXT,
  pickup_lat REAL,
  pickup_lng REAL,
  insurance_policy_ref TEXT,
  insurance_expires_on TEXT,
  roadworthy_expires_on TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (vehicle_id, environment)
);

INSERT OR IGNORE INTO rental_listings_v2 (
  vehicle_id, environment, daily_price, deposit_amount, notes, active,
  hourly_enabled, half_day_enabled, full_day_enabled, created_at, updated_at
)
SELECT
  vehicle_id,
  COALESCE(environment, 'live'),
  daily_price,
  deposit_amount,
  notes,
  active,
  COALESCE(hourly_enabled, 1),
  COALESCE(half_day_enabled, 1),
  COALESCE(full_day_enabled, 1),
  created_at,
  updated_at
FROM rental_listings;

DROP TABLE rental_listings;
ALTER TABLE rental_listings_v2 RENAME TO rental_listings;
CREATE INDEX IF NOT EXISTS idx_rental_listings_env_active ON rental_listings(environment, active, daily_price);

ALTER TABLE rentals ADD COLUMN funded_amount INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rentals ADD COLUMN funding_status TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE rentals ADD COLUMN request_idempotency_key TEXT;
ALTER TABLE rentals ADD COLUMN request_fingerprint TEXT;
ALTER TABLE rentals ADD COLUMN quote_version TEXT;
ALTER TABLE rentals ADD COLUMN expected_total INTEGER;
ALTER TABLE rentals ADD COLUMN terms_accepted_at TEXT;
ALTER TABLE rentals ADD COLUMN terms_version TEXT;
ALTER TABLE rentals ADD COLUMN age_confirmed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rentals ADD COLUMN overtime_grace_hours INTEGER;
ALTER TABLE rentals ADD COLUMN scheduled_starts_at TEXT;
ALTER TABLE rentals ADD COLUMN scheduled_ends_at TEXT;
ALTER TABLE rentals ADD COLUMN handover_pin_hash TEXT;
ALTER TABLE rentals ADD COLUMN handover_pin_expires_at TEXT;
ALTER TABLE rentals ADD COLUMN renter_handover_ack_at TEXT;
ALTER TABLE rentals ADD COLUMN renter_handover_inspection_id TEXT;
ALTER TABLE rentals ADD COLUMN return_pin_hash TEXT;
ALTER TABLE rentals ADD COLUMN return_pin_expires_at TEXT;
ALTER TABLE rentals ADD COLUMN renter_return_ack_at TEXT;
ALTER TABLE rentals ADD COLUMN renter_return_inspection_id TEXT;
ALTER TABLE rentals ADD COLUMN renter_dispute_note TEXT;
ALTER TABLE rentals ADD COLUMN dispute_resolution_note TEXT;
ALTER TABLE rentals ADD COLUMN dispute_resolved_by TEXT;
ALTER TABLE rentals ADD COLUMN dispute_resolved_at TEXT;
ALTER TABLE rentals ADD COLUMN settlement_error TEXT;
ALTER TABLE rentals ADD COLUMN owner_payout_tx TEXT;
ALTER TABLE rentals ADD COLUMN renter_refund_tx TEXT;
ALTER TABLE rentals ADD COLUMN cancel_refund_tx TEXT;
ALTER TABLE rentals ADD COLUMN incident_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE rentals ADD COLUMN incident_notes TEXT;
ALTER TABLE rentals ADD COLUMN incident_reported_at TEXT;
ALTER TABLE rentals ADD COLUMN incident_reported_by TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_rentals_idempotency
  ON rentals(renter_id, environment, request_idempotency_key)
  WHERE request_idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rentals_vehicle_env_status ON rentals(vehicle_id, environment, status);

UPDATE rentals
SET scheduled_starts_at = starts_at,
    scheduled_ends_at = ends_at
WHERE scheduled_starts_at IS NULL;

UPDATE rentals
SET funded_amount = rent_amount + deposit_amount,
    funding_status = CASE
      WHEN settled_at IS NOT NULL THEN 'settled'
      WHEN status IN ('cancelled', 'declined') AND deposit_status = 'released' THEN 'refunded'
      ELSE 'funded'
    END
WHERE funding_status = 'legacy'
  AND (deposit_ledger_tx IS NOT NULL OR deposit_amount = 0 OR settled_at IS NOT NULL);

ALTER TABLE rental_inspections ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE rental_inspections ADD COLUMN acknowledged_by TEXT;
ALTER TABLE rental_inspections ADD COLUMN acknowledged_at TEXT;
ALTER TABLE rental_inspections ADD COLUMN environment TEXT NOT NULL DEFAULT 'live';

UPDATE rental_inspections
SET environment = COALESCE((SELECT r.environment FROM rentals r WHERE r.id = rental_inspections.rental_id), 'live');

ALTER TABLE rental_inspection_photos ADD COLUMN sha256 TEXT;
ALTER TABLE rental_inspection_photos ADD COLUMN byte_size INTEGER;
ALTER TABLE rental_inspection_photos ADD COLUMN mime_type TEXT;
ALTER TABLE rental_inspection_photos ADD COLUMN server_received_at TEXT;

ALTER TABLE selfdrive_renter_kyc ADD COLUMN permit_number TEXT;
ALTER TABLE selfdrive_renter_kyc ADD COLUMN permit_expiry TEXT;
ALTER TABLE selfdrive_renter_kyc ADD COLUMN permit_class TEXT;
ALTER TABLE selfdrive_renter_kyc ADD COLUMN permit_photo_key TEXT;
ALTER TABLE selfdrive_renter_kyc ADD COLUMN date_of_birth TEXT;
ALTER TABLE selfdrive_renter_kyc ADD COLUMN review_expires_at TEXT;

CREATE TABLE IF NOT EXISTS rental_events (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  event_type TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  payload_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_rental_events_rental ON rental_events(rental_id, created_at);

CREATE TABLE IF NOT EXISTS rental_extensions (
  id TEXT PRIMARY KEY,
  rental_id TEXT NOT NULL REFERENCES rentals(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  requested_ends_at TEXT NOT NULL,
  additional_rent INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'approved', 'declined', 'cancelled')),
  requested_by TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_rental_extensions_rental ON rental_extensions(rental_id, status);
