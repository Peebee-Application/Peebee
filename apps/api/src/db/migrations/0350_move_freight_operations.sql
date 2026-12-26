-- Peebee Move freight operations hardening (P0-1 through P1-7):
-- Additive, non-conflicting migration. All new columns and tables are guarded
-- via hasColumn()/hasTable() so existing Rides, Car, Parcels, Relay, Selfdrive,
-- VIP, Ambulance, Checkout, and Partner flows remain intact before and after rollout.

-- 1. Numeric cargo limits, labor/access tariffs, road-distance factor, and tariff version on vehicle_categories.
ALTER TABLE vehicle_categories ADD COLUMN max_payload_kg INTEGER;
ALTER TABLE vehicle_categories ADD COLUMN max_volume_m3 REAL;
ALTER TABLE vehicle_categories ADD COLUMN max_length_cm INTEGER;
ALTER TABLE vehicle_categories ADD COLUMN max_width_cm INTEGER;
ALTER TABLE vehicle_categories ADD COLUMN max_height_cm INTEGER;
ALTER TABLE vehicle_categories ADD COLUMN road_distance_factor REAL NOT NULL DEFAULT 1.25;
ALTER TABLE vehicle_categories ADD COLUMN helpers_supported INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vehicle_categories ADD COLUMN max_helpers INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vehicle_categories ADD COLUMN helper_fee_per_helper INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vehicle_categories ADD COLUMN stairs_fee_per_floor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vehicle_categories ADD COLUMN waiting_fee_per_hour INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vehicle_categories ADD COLUMN tariff_version INTEGER NOT NULL DEFAULT 1;

-- Backfill seeded cargo categories with conservative numeric defaults only where unset.
UPDATE vehicle_categories
SET max_payload_kg = 800, max_volume_m3 = 6.0, max_length_cm = 240, max_width_cm = 150, max_height_cm = 140,
    helpers_supported = 1, max_helpers = 2, helper_fee_per_helper = 15000, stairs_fee_per_floor = 5000, waiting_fee_per_hour = 15000
WHERE id = 'peebee-cargo-van' AND max_payload_kg IS NULL;

UPDATE vehicle_categories
SET max_payload_kg = 1000, max_volume_m3 = 4.5, max_length_cm = 230, max_width_cm = 160, max_height_cm = 120,
    helpers_supported = 1, max_helpers = 2, helper_fee_per_helper = 15000, stairs_fee_per_floor = 5000, waiting_fee_per_hour = 15000
WHERE id = 'peebee-cargo-pickup' AND max_payload_kg IS NULL;

UPDATE vehicle_categories
SET max_payload_kg = 3000, max_volume_m3 = 18.0, max_length_cm = 420, max_width_cm = 200, max_height_cm = 210,
    helpers_supported = 1, max_helpers = 4, helper_fee_per_helper = 20000, stairs_fee_per_floor = 10000, waiting_fee_per_hour = 25000
WHERE id = 'peebee-cargo-truck-3t' AND max_payload_kg IS NULL;

UPDATE vehicle_categories
SET max_payload_kg = 7000, max_volume_m3 = 36.0, max_length_cm = 620, max_width_cm = 230, max_height_cm = 240,
    helpers_supported = 1, max_helpers = 6, helper_fee_per_helper = 25000, stairs_fee_per_floor = 15000, waiting_fee_per_hour = 35000
WHERE id = 'peebee-cargo-truck-7t' AND max_payload_kg IS NULL;

-- 2. Verified per-vehicle freight capacity, dimensions, helper supply, and maintenance downtime.
ALTER TABLE vehicles ADD COLUMN verified_payload_kg INTEGER;
ALTER TABLE vehicles ADD COLUMN cargo_length_cm INTEGER;
ALTER TABLE vehicles ADD COLUMN cargo_width_cm INTEGER;
ALTER TABLE vehicles ADD COLUMN cargo_height_cm INTEGER;
ALTER TABLE vehicles ADD COLUMN cargo_verified_at TEXT;
ALTER TABLE vehicles ADD COLUMN cargo_verified_by TEXT REFERENCES users(id);
ALTER TABLE vehicles ADD COLUMN cargo_verification_notes TEXT;
ALTER TABLE vehicles ADD COLUMN available_helpers INTEGER NOT NULL DEFAULT 0;
ALTER TABLE vehicles ADD COLUMN maintenance_until TEXT;

-- 3. Server-issued immutable Move quotes (P0-1, P0-2, P0-5).
CREATE TABLE IF NOT EXISTS move_quotes (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  category_id TEXT NOT NULL REFERENCES vehicle_categories(id),
  tariff_version INTEGER NOT NULL DEFAULT 1,
  pickup_area TEXT,
  pickup_address TEXT,
  pickup_lat REAL NOT NULL,
  pickup_lng REAL NOT NULL,
  destination_area TEXT,
  destination_address TEXT,
  destination_lat REAL NOT NULL,
  destination_lng REAL NOT NULL,
  straight_line_km REAL NOT NULL,
  estimated_road_km REAL NOT NULL,
  distance_basis TEXT NOT NULL DEFAULT 'road_estimate',
  manifest_json TEXT NOT NULL,
  helpers_requested INTEGER NOT NULL DEFAULT 0,
  helpers_included INTEGER NOT NULL DEFAULT 0,
  transport_fare INTEGER NOT NULL,
  helper_fare INTEGER NOT NULL DEFAULT 0,
  access_fare INTEGER NOT NULL DEFAULT 0,
  total_fare INTEGER NOT NULL,
  scheduled_for TEXT,
  estimated_duration_minutes INTEGER NOT NULL DEFAULT 90,
  supply_available INTEGER NOT NULL DEFAULT 0,
  suitability_status TEXT NOT NULL DEFAULT 'suitable' CHECK (suitability_status IN ('suitable', 'requires_review', 'unsuitable')),
  suitability_notes TEXT,
  expires_at TEXT NOT NULL,
  consumed_order_id TEXT REFERENCES orders(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_move_quotes_customer ON move_quotes(customer_id, environment, created_at DESC);

-- 4. Dedicated Move freight booking, manifest, labor contract, custody state machine, and agreement snapshot (P0-1..P0-5).
CREATE TABLE IF NOT EXISTS move_bookings (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  quote_id TEXT REFERENCES move_quotes(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  customer_id TEXT NOT NULL REFERENCES users(id),
  category_id TEXT NOT NULL REFERENCES vehicle_categories(id),
  manifest_version INTEGER NOT NULL DEFAULT 1,
  manifest_json TEXT NOT NULL,
  manifest_locked_at TEXT,
  declared_weight_kg REAL,
  declared_volume_m3 REAL,
  max_item_length_cm INTEGER,
  max_item_width_cm INTEGER,
  max_item_height_cm INTEGER,
  package_count INTEGER,
  fragile INTEGER NOT NULL DEFAULT 0,
  restricted_review_required INTEGER NOT NULL DEFAULT 0,
  restricted_review_status TEXT NOT NULL DEFAULT 'not_required' CHECK (restricted_review_status IN ('not_required', 'pending', 'approved', 'rejected')),
  restricted_reviewed_by TEXT REFERENCES users(id),
  restricted_reviewed_at TEXT,
  restricted_review_note TEXT,
  helpers_requested INTEGER NOT NULL DEFAULT 0,
  helpers_accepted INTEGER NOT NULL DEFAULT 0,
  transport_fare INTEGER NOT NULL DEFAULT 0,
  helper_fare INTEGER NOT NULL DEFAULT 0,
  access_fare INTEGER NOT NULL DEFAULT 0,
  revised_extras_fare INTEGER NOT NULL DEFAULT 0,
  total_agreed_fare INTEGER NOT NULL DEFAULT 0,
  helper_payout_amount INTEGER NOT NULL DEFAULT 0,
  estimated_duration_minutes INTEGER NOT NULL DEFAULT 90,
  scheduled_for TEXT,
  freight_stage TEXT NOT NULL DEFAULT 'quoted' CHECK (freight_stage IN (
    'quoted', 'payment_pending', 'funded', 'assigned',
    'driver_at_collection', 'manifest_agreed', 'loaded_in_custody',
    'in_transit', 'arrived_destination', 'unloaded_confirmed',
    'completed', 'exception_hold', 'cancelled', 'returned'
  )),
  sender_name TEXT,
  sender_phone TEXT,
  recipient_name TEXT,
  recipient_phone TEXT,
  loading_code TEXT,
  unloading_code TEXT,
  driver_arrived_collection_at TEXT,
  manifest_driver_agreed_at TEXT,
  manifest_sender_agreed_at TEXT,
  loading_driver_confirmed_at TEXT,
  loading_sender_confirmed_at TEXT,
  loading_condition_note TEXT,
  custody_active INTEGER NOT NULL DEFAULT 0,
  departed_at TEXT,
  arrived_destination_at TEXT,
  unloading_driver_confirmed_at TEXT,
  unloading_recipient_confirmed_at TEXT,
  unloading_condition TEXT CHECK (unloading_condition IN ('good', 'partial', 'damaged', 'refused')),
  unloading_condition_note TEXT,
  completed_at TEXT,
  agreement_snapshot_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_move_bookings_env_stage ON move_bookings(environment, freight_stage, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_move_bookings_custody ON move_bookings(environment, custody_active, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_move_bookings_schedule ON move_bookings(environment, scheduled_for) WHERE scheduled_for IS NOT NULL;

-- 5. Customer-approved price revisions / extras (P0-2, Test #17).
CREATE TABLE IF NOT EXISTS move_price_revisions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  proposed_by TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL CHECK (reason IN ('extra_distance', 'stairs_access', 'extra_labor', 'waiting_time', 'load_change', 'extra_stop')),
  details TEXT,
  delta_amount INTEGER NOT NULL CHECK (delta_amount > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'funded', 'rejected', 'expired')),
  decided_by TEXT REFERENCES users(id),
  decided_at TEXT,
  payment_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_move_revisions_order ON move_price_revisions(order_id, created_at DESC);

-- 6. Privacy-scoped freight custody evidence photos (P0-1, P0-3, P1-7).
CREATE TABLE IF NOT EXISTS move_evidence (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  phase TEXT NOT NULL CHECK (phase IN ('manifest', 'loading', 'transit_issue', 'unloading', 'return', 'claim')),
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  uploader_role TEXT NOT NULL CHECK (uploader_role IN ('customer', 'driver', 'owner', 'admin')),
  object_key TEXT NOT NULL,
  caption TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_move_evidence_order ON move_evidence(order_id, phase, created_at ASC);

-- 7. Freight claims, incidents, and dual-control Support -> Finance resolution (P0-3, P1-6, P1-7).
CREATE TABLE IF NOT EXISTS move_claims (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  reported_by TEXT NOT NULL REFERENCES users(id),
  reporter_role TEXT NOT NULL CHECK (reporter_role IN ('customer', 'driver', 'owner', 'admin')),
  kind TEXT NOT NULL CHECK (kind IN ('damaged', 'missing', 'partial_delivery', 'inaccessible', 'refused_load', 'vehicle_failure', 'driver_no_show', 'off_network_handover', 'other')),
  affected_items_json TEXT,
  description TEXT NOT NULL,
  claimed_amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'approved_for_finance', 'resolved', 'rejected')),
  resolution_note TEXT,
  approved_payout_amount INTEGER,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  finance_approved_by TEXT REFERENCES users(id),
  finance_approved_at TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_move_claims_env_status ON move_claims(environment, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_move_claims_order ON move_claims(order_id);

-- 8. Move custody & operational audit timeline (P0-3, P1-7).
CREATE TABLE IF NOT EXISTS move_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  freight_stage TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  note TEXT NOT NULL,
  meta_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_move_events_order ON move_events(order_id, created_at ASC);
