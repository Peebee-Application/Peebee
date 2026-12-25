-- Parcels & Relay P0/P1 remediation hardening (additive, forward-compatible).
-- Every column and table added here is guarded via hasColumn()/hasTable() in
-- application code so live traffic keeps working until this migration is applied.

-- 1. Parcel custody, sender pickup confirmation, delegated recipient & metadata on orders
ALTER TABLE orders ADD COLUMN parcel_pickup_code TEXT;
ALTER TABLE orders ADD COLUMN parcel_pickup_confirmed_at TEXT;
ALTER TABLE orders ADD COLUMN parcel_pickup_confirmed_by TEXT;
ALTER TABLE orders ADD COLUMN parcel_recipient_name TEXT;
ALTER TABLE orders ADD COLUMN parcel_recipient_phone TEXT;
ALTER TABLE orders ADD COLUMN parcel_metadata_json TEXT;
ALTER TABLE orders ADD COLUMN parcel_custody_state TEXT;

-- 2. Independent settlement & credential hygiene on order_relay_legs
ALTER TABLE order_relay_legs ADD COLUMN settlement_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE order_relay_legs ADD COLUMN settlement_error TEXT;
ALTER TABLE order_relay_legs ADD COLUMN settlement_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_relay_legs ADD COLUMN handoff_code_expires_at TEXT;
ALTER TABLE order_relay_legs ADD COLUMN handoff_code_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_relay_legs ADD COLUMN handoff_code_revoked_at TEXT;

-- 3. Station intake, overdue & attempt controls on order_relay and fuel_station_outlets
ALTER TABLE order_relay ADD COLUMN intake_note TEXT;
ALTER TABLE order_relay ADD COLUMN overdue_at TEXT;
ALTER TABLE order_relay ADD COLUMN collect_code_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_relay ADD COLUMN release_code_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE fuel_station_outlets ADD COLUMN relay_max_parcels INTEGER;
ALTER TABLE fuel_station_outlets ADD COLUMN relay_hours_json TEXT;

-- 4. Atomic recoverable late-last-mile upgrade intents
CREATE TABLE IF NOT EXISTS relay_last_mile_intents (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  bundle_id TEXT,
  customer_id TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'live',
  version INTEGER NOT NULL DEFAULT 1,
  quoted_fee INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  payment_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_relay_last_mile_intents_order ON relay_last_mile_intents (order_id, status);

-- 5. Distinct parcel/relay incident & exception tracking (return, lost, damaged, refused, unclaimed, bag partial, escalation)
CREATE TABLE IF NOT EXISTS parcel_incidents (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'live',
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  custodian_type TEXT,
  custodian_id TEXT,
  reported_by TEXT NOT NULL,
  evidence_json TEXT,
  notes TEXT,
  resolution_note TEXT,
  resolved_by TEXT,
  resolved_at TEXT,
  compensation_amount INTEGER,
  compensation_approved_by TEXT,
  compensation_approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_parcel_incidents_order ON parcel_incidents (order_id, status);
CREATE INDEX IF NOT EXISTS idx_parcel_incidents_env_status ON parcel_incidents (environment, status, created_at);

-- 6. Multi-store bag relay transition audit / partial exception reconciliation
CREATE TABLE IF NOT EXISTS relay_bag_transitions (
  id TEXT PRIMARY KEY,
  bundle_id TEXT NOT NULL,
  lead_order_id TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress',
  total_children INTEGER NOT NULL DEFAULT 0,
  succeeded_children INTEGER NOT NULL DEFAULT 0,
  failed_children_json TEXT,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_relay_bag_transitions_bundle ON relay_bag_transitions (bundle_id, created_at);
