-- RideShare RS2 hardening (RS2-01..RS2-06):
-- 1. Independent Admin vehicle insurance verification metadata (insurance_verified_at, insurance_verified_by, insurance_doc_key).
-- 2. Stop arrival evidence provenance (evidence_source, distance_meters) distinguishing GPS-verified from manual offline fallback.
-- 3. Atomic schedule slot reservation table preventing concurrent driver/vehicle double-booking.
-- 4. One canonical active disruption index per trip for idempotent resumable disruption recovery.
-- Strictly additive; all API code checks hasColumn()/hasTable() before use.

ALTER TABLE vehicles ADD COLUMN insurance_verified_at TEXT;
ALTER TABLE vehicles ADD COLUMN insurance_verified_by TEXT;
ALTER TABLE vehicles ADD COLUMN insurance_doc_key TEXT;

ALTER TABLE carpool_stop_events ADD COLUMN evidence_source TEXT NOT NULL DEFAULT 'manual_offline_fallback';
ALTER TABLE carpool_stop_events ADD COLUMN distance_meters INTEGER;

CREATE TABLE IF NOT EXISTS carpool_schedule_slots (
  slot_key TEXT PRIMARY KEY,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('driver', 'vehicle')),
  resource_id TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  trip_id TEXT NOT NULL REFERENCES carpool_trips(id),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_carpool_schedule_slots_trip ON carpool_schedule_slots(trip_id);
CREATE INDEX IF NOT EXISTS idx_carpool_schedule_slots_resource ON carpool_schedule_slots(environment, resource_type, resource_id, starts_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_carpool_disruptions_active_trip
  ON carpool_disruptions(trip_id)
  WHERE status IN ('in_progress', 'needs_attention');
