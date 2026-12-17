CREATE TABLE IF NOT EXISTS spaces (
 id TEXT PRIMARY KEY, environment TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id),
 authorized_manager_id TEXT REFERENCES users(id),
 cluster TEXT NOT NULL CHECK(cluster IN ('stay','homes','offices','storage')),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','pending_docs','verification_in_progress','verified_active','suspended_flagged')),
 public_json TEXT NOT NULL CHECK(json_valid(public_json)),
 private_json TEXT NOT NULL CHECK(json_valid(private_json)),
 revision INTEGER NOT NULL DEFAULT 0, expires INTEGER, blacklisted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS spaces_search ON spaces(environment,cluster,status,expires);
CREATE TABLE IF NOT EXISTS space_reviews (
 id TEXT PRIMARY KEY, space_id TEXT NOT NULL REFERENCES spaces(id), reviewer TEXT NOT NULL,
 decision TEXT NOT NULL, evidence TEXT NOT NULL, recorded_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS space_bookings (
 id TEXT PRIMARY KEY, space_id TEXT NOT NULL REFERENCES spaces(id), customer TEXT NOT NULL REFERENCES users(id),
 starts INTEGER NOT NULL, ends INTEGER NOT NULL CHECK(ends>starts), detail TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested', paid_at INTEGER
);
CREATE INDEX IF NOT EXISTS spaces_calendar ON space_bookings(space_id,status,starts,ends);
CREATE TRIGGER IF NOT EXISTS spaces_overlap BEFORE UPDATE OF status,ends ON space_bookings
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM space_bookings b WHERE b.space_id=NEW.space_id
 AND b.id<>NEW.id AND b.status='confirmed' AND b.starts<NEW.ends AND b.ends>NEW.starts)
BEGIN SELECT RAISE(ABORT,'space_unavailable'); END;
CREATE TABLE IF NOT EXISTS space_events (
 id TEXT PRIMARY KEY, booking TEXT NOT NULL REFERENCES space_bookings(id), actor TEXT NOT NULL,
 kind TEXT NOT NULL, payload TEXT NOT NULL, recorded_at TEXT DEFAULT CURRENT_TIMESTAMP,
 confirmed_by TEXT, confirmed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS spaces_once ON space_events(booking,kind) WHERE kind IN ('intake','release','payment','payout');
CREATE TABLE IF NOT EXISTS space_outbox (
 id TEXT PRIMARY KEY, booking TEXT NOT NULL REFERENCES space_bookings(id), topic TEXT NOT NULL,
 payload TEXT NOT NULL, due INTEGER NOT NULL, delivered INTEGER
);
CREATE TABLE IF NOT EXISTS space_media (
 id TEXT PRIMARY KEY, environment TEXT NOT NULL, owner TEXT NOT NULL, booking TEXT REFERENCES space_bookings(id), image TEXT NOT NULL
);
