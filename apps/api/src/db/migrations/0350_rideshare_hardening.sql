-- RideShare hardening:
-- 1. Distinguish route pause withdrawal from deliberate trip cancellation,
--    and freeze estimated duration and validated stops on each trip instance.
-- 2. Track per-seat validated stop IDs, explicit boarding status, and disruption reason.
-- 3. Scope rideshare_route_follows by environment (live vs sandbox).
-- All API code guards these columns with hasColumn() so deploys remain safe before manual D1 apply.

ALTER TABLE carpool_trips ADD COLUMN cancel_reason TEXT;
ALTER TABLE carpool_trips ADD COLUMN estimated_duration_min INTEGER;
ALTER TABLE carpool_trips ADD COLUMN stops_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE carpool_seats ADD COLUMN pickup_stop_id TEXT;
ALTER TABLE carpool_seats ADD COLUMN dropoff_stop_id TEXT;
ALTER TABLE carpool_seats ADD COLUMN boarding_status TEXT NOT NULL DEFAULT 'scheduled';
ALTER TABLE carpool_seats ADD COLUMN disruption_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_carpool_trips_env_driver_time ON carpool_trips(environment, driver_id, depart_at);
CREATE INDEX IF NOT EXISTS idx_carpool_trips_env_vehicle_time ON carpool_trips(environment, vehicle_id, depart_at);

CREATE TABLE IF NOT EXISTS rideshare_route_follows_v2 (
  user_id TEXT NOT NULL REFERENCES users(id),
  route_key TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  origin_label TEXT NOT NULL,
  dest_label TEXT NOT NULL,
  notify_on TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, route_key, environment)
);
INSERT OR IGNORE INTO rideshare_route_follows_v2 (user_id, route_key, environment, origin_label, dest_label, notify_on, created_at)
SELECT user_id, route_key, 'live', origin_label, dest_label, notify_on, created_at FROM rideshare_route_follows;
PRAGMA legacy_alter_table = ON;
DROP TABLE rideshare_route_follows;
ALTER TABLE rideshare_route_follows_v2 RENAME TO rideshare_route_follows;
PRAGMA legacy_alter_table = OFF;
CREATE INDEX IF NOT EXISTS idx_rideshare_route_follows_env_route ON rideshare_route_follows(environment, route_key);
