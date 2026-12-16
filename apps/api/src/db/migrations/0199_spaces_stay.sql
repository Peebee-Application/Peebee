-- One physical unit per listing; hourly and nightly bookings share its calendar.
CREATE TABLE IF NOT EXISTS stay_listings (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  environment TEXT NOT NULL CHECK (environment IN ('live', 'sandbox')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  data_json TEXT NOT NULL CHECK (json_valid(data_json)),
  arrival_instructions TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS stay_catalogue ON stay_listings(environment, status, created_at);
CREATE INDEX IF NOT EXISTS stay_host_listings ON stay_listings(owner_id, environment, created_at);

CREATE TABLE IF NOT EXISTS stay_intervals (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES stay_listings(id),
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  blocked_until_ms INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('held', 'confirmed', 'blocked', 'released')),
  hold_until_ms INTEGER,
  CHECK (end_ms > start_ms AND blocked_until_ms >= end_ms),
  CHECK ((status = 'held' AND hold_until_ms IS NOT NULL) OR status <> 'held')
);
CREATE INDEX IF NOT EXISTS stay_interval_lookup ON stay_intervals(listing_id, start_ms, blocked_until_ms);
CREATE TRIGGER IF NOT EXISTS stay_interval_no_overlap_insert BEFORE INSERT ON stay_intervals
WHEN NEW.status IN ('held', 'confirmed', 'blocked')
  AND EXISTS (
    SELECT 1 FROM stay_intervals b
    WHERE b.listing_id = NEW.listing_id
      AND (b.status IN ('confirmed', 'blocked') OR (b.status = 'held' AND b.hold_until_ms > (unixepoch('now') * 1000 + CAST(substr(strftime('%f', 'now'), 4, 3) AS INTEGER))))
      AND b.start_ms < NEW.blocked_until_ms AND b.blocked_until_ms > NEW.start_ms
  )
BEGIN SELECT RAISE(ABORT, 'stay_interval_unavailable'); END;

CREATE TRIGGER IF NOT EXISTS stay_interval_no_overlap_update BEFORE UPDATE ON stay_intervals
WHEN NEW.status IN ('held', 'confirmed', 'blocked')
  AND EXISTS (
    SELECT 1 FROM stay_intervals b
    WHERE b.listing_id = NEW.listing_id AND b.id <> OLD.id
      AND (b.status IN ('confirmed', 'blocked') OR (b.status = 'held' AND b.hold_until_ms > (unixepoch('now') * 1000 + CAST(substr(strftime('%f', 'now'), 4, 3) AS INTEGER))))
      AND b.start_ms < NEW.blocked_until_ms AND b.blocked_until_ms > NEW.start_ms
  )
BEGIN SELECT RAISE(ABORT, 'stay_interval_unavailable'); END;
