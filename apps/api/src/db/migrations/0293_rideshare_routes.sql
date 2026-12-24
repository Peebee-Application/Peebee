-- Rideshare built around regular routes.
-- A driver publishes a route that repeats on set days; the API turns each live
-- route into bookable carpool_trips (route_id links them), so seat booking,
-- payment, chat and tracking keep using the existing carpool flow. Passengers
-- can follow a route to hear when trips are posted. New tables and one new
-- nullable column only; code checks for them before use.
CREATE TABLE IF NOT EXISTS rideshare_routes (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES users(id),
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  category_id TEXT NOT NULL REFERENCES vehicle_categories(id),
  origin_label TEXT NOT NULL,
  origin_lat REAL NOT NULL,
  origin_lng REAL NOT NULL,
  dest_label TEXT NOT NULL,
  dest_lat REAL NOT NULL,
  dest_lng REAL NOT NULL,
  stops_json TEXT NOT NULL DEFAULT '[]',
  -- Monday-first weekdays as a bit mask: bit 0 = Monday … bit 6 = Sunday.
  days_mask INTEGER NOT NULL CHECK (days_mask BETWEEN 1 AND 127),
  -- Kampala time, HH:MM.
  depart_time TEXT NOT NULL,
  seats INTEGER NOT NULL CHECK (seats BETWEEN 1 AND 60),
  seat_price INTEGER NOT NULL CHECK (seat_price > 0),
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'paused', 'deleted')),
  insurance_confirmed_at TEXT,
  terms_accepted_at TEXT,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_rideshare_routes_driver ON rideshare_routes(driver_id, status);
CREATE INDEX IF NOT EXISTS idx_rideshare_routes_live ON rideshare_routes(status, environment);

ALTER TABLE carpool_trips ADD COLUMN route_id TEXT REFERENCES rideshare_routes(id);
CREATE INDEX IF NOT EXISTS idx_carpool_trips_route ON carpool_trips(route_id, depart_at);

CREATE TABLE IF NOT EXISTS rideshare_route_follows (
  user_id TEXT NOT NULL REFERENCES users(id),
  route_key TEXT NOT NULL,
  origin_label TEXT NOT NULL,
  dest_label TEXT NOT NULL,
  -- A Kampala date the passenger wants to hear about ("Notify me"), or NULL for every new trip.
  notify_on TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, route_key)
);
CREATE INDEX IF NOT EXISTS idx_rideshare_route_follows_route ON rideshare_route_follows(route_key);
