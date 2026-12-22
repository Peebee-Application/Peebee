-- Private Celebration guest core. Apply manually after 0226. Additive and dormant until enabled.
CREATE TABLE IF NOT EXISTS clarion_celebrations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  template TEXT NOT NULL CHECK(template IN ('birthday','wedding')),
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  venue TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','cancelled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_clarion_celebrations_owner ON clarion_celebrations(owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS clarion_celebration_guests (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES clarion_celebrations(id),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  invite_hash TEXT NOT NULL UNIQUE,
  invite_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'invited' CHECK(status IN ('invited','yes','no','revoked')),
  checked_in_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(event_id, phone)
);
CREATE INDEX IF NOT EXISTS idx_clarion_celebration_guests_event ON clarion_celebration_guests(event_id, status);

CREATE TABLE IF NOT EXISTS clarion_celebration_wishes (
  guest_id TEXT PRIMARY KEY REFERENCES clarion_celebration_guests(id),
  event_id TEXT NOT NULL REFERENCES clarion_celebrations(id),
  text TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_clarion_celebration_wishes_event ON clarion_celebration_wishes(event_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS clarion_celebration_staff (
  event_id TEXT NOT NULL REFERENCES clarion_celebrations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY(event_id,user_id)
);

CREATE TABLE IF NOT EXISTS clarion_celebration_audit (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES clarion_celebrations(id),
  guest_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
