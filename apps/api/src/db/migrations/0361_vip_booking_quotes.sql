CREATE TABLE IF NOT EXISTS vip_booking_quotes (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  input_fingerprint TEXT NOT NULL,
  terms_version INTEGER NOT NULL,
  tariff_json TEXT NOT NULL,
  trip_amount INTEGER NOT NULL CHECK (trip_amount >= 0),
  hire_amount INTEGER NOT NULL CHECK (hire_amount >= 0),
  extras_amount INTEGER NOT NULL DEFAULT 0 CHECK (extras_amount >= 0),
  vehicle_id TEXT REFERENCES vehicles(id),
  driver_id TEXT REFERENCES users(id),
  assignment_id TEXT REFERENCES vehicle_assignments(id),
  requirements_json TEXT NOT NULL DEFAULT '{}',
  extras_json TEXT NOT NULL DEFAULT '[]',
  starts_at TEXT,
  ends_at TEXT,
  reserve_from TEXT,
  reserve_until TEXT,
  expires_at TEXT NOT NULL,
  order_id TEXT UNIQUE REFERENCES orders(id)
);

CREATE INDEX IF NOT EXISTS vip_booking_quotes_customer
  ON vip_booking_quotes (customer_id, environment, expires_at);
CREATE INDEX IF NOT EXISTS vip_booking_quotes_intent
  ON vip_booking_quotes (customer_id, environment, input_fingerprint) WHERE order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS vip_vehicle_inventory (
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  passenger_seats INTEGER NOT NULL CHECK (passenger_seats > 0),
  luggage_pieces INTEGER NOT NULL CHECK (luggage_pieces >= 0),
  wheelchair_accessible INTEGER NOT NULL CHECK (wheelchair_accessible IN (0, 1)),
  extras_json TEXT NOT NULL,
  verification_expires_at TEXT,
  verified_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (vehicle_id, environment)
);

CREATE TABLE IF NOT EXISTS vip_vehicle_blackouts (
  id TEXT PRIMARY KEY,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL CHECK (ends_at > starts_at),
  reason TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS vip_vehicle_blackouts_window
  ON vip_vehicle_blackouts (vehicle_id, environment, starts_at);

CREATE TABLE IF NOT EXISTS vip_reservations (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  driver_id TEXT NOT NULL REFERENCES users(id),
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  owner_id TEXT NOT NULL REFERENCES users(id),
  assignment_id TEXT NOT NULL REFERENCES vehicle_assignments(id),
  reserve_from TEXT NOT NULL,
  reserve_until TEXT NOT NULL CHECK (reserve_until > reserve_from),
  agreement_json TEXT NOT NULL,
  accepted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS vip_reservations_driver
  ON vip_reservations (driver_id, environment, reserve_from);
CREATE INDEX IF NOT EXISTS vip_reservations_vehicle
  ON vip_reservations (vehicle_id, environment, reserve_from);

CREATE TABLE IF NOT EXISTS vip_hire_adjustments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  kind TEXT NOT NULL CHECK (kind IN ('extension', 'break', 'early_end', 'dispute')),
  status TEXT NOT NULL CHECK (status IN ('proposed', 'review', 'applied', 'declined')),
  proposer_id TEXT NOT NULL REFERENCES users(id),
  consented_by TEXT REFERENCES users(id),
  reviewed_by TEXT REFERENCES users(id),
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 0),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  proposed_end_at TEXT NOT NULL,
  reason TEXT NOT NULL,
  decision_note TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS vip_hire_adjustments_pending
  ON vip_hire_adjustments (order_id) WHERE status IN ('proposed', 'review');

CREATE TABLE IF NOT EXISTS vip_replacement_offers (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  previous_vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  previous_driver_id TEXT NOT NULL REFERENCES users(id),
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  driver_id TEXT NOT NULL REFERENCES users(id),
  assignment_id TEXT NOT NULL REFERENCES vehicle_assignments(id),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  reserve_from TEXT NOT NULL,
  reserve_until TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  approved_at TEXT
);
