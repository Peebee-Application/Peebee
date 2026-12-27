-- RideShare Phase 2 hardening (P0-1..P1-5):
-- 1. Verified per-vehicle insurance expiry & frozen per-occurrence vehicle capacity.
-- 2. Stop-by-stop physical progression (arrived_stop_id, stop events, per-seat pickup/board/dropoff timestamps).
-- 3. Durable multi-passenger disruption saga (disruption_status, carpool_disruptions).
-- 4. Immutable seat booking terms snapshot & refund reconciliation status.
-- Strictly additive; all API code checks hasColumn()/hasTable() before use.

ALTER TABLE vehicles ADD COLUMN insurance_expiry TEXT;

ALTER TABLE carpool_trips ADD COLUMN vehicle_seat_capacity INTEGER;
ALTER TABLE carpool_trips ADD COLUMN disruption_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE carpool_trips ADD COLUMN disruption_reason TEXT;
ALTER TABLE carpool_trips ADD COLUMN current_stop_id TEXT;
ALTER TABLE carpool_trips ADD COLUMN current_stop_arrived_at TEXT;

ALTER TABLE carpool_seats ADD COLUMN pickup_arrived_at TEXT;
ALTER TABLE carpool_seats ADD COLUMN boarded_at TEXT;
ALTER TABLE carpool_seats ADD COLUMN dropped_off_at TEXT;
ALTER TABLE carpool_seats ADD COLUMN refund_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE carpool_seats ADD COLUMN terms_snapshot_json TEXT;

CREATE TABLE IF NOT EXISTS carpool_stop_events (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES carpool_trips(id),
  stop_id TEXT NOT NULL,
  stop_order INTEGER NOT NULL,
  stop_label TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('arrived', 'departed')),
  lat REAL,
  lng REAL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_carpool_stop_events_trip ON carpool_stop_events(trip_id, created_at);

CREATE TABLE IF NOT EXISTS carpool_disruptions (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES carpool_trips(id),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  trigger_type TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'needs_attention')),
  total_seats INTEGER NOT NULL DEFAULT 0,
  resolved_seats INTEGER NOT NULL DEFAULT 0,
  onboard_seats INTEGER NOT NULL DEFAULT 0,
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_carpool_disruptions_trip ON carpool_disruptions(trip_id, status);
