-- Private event updates, comments, and guestbook moderation. Apply before activation.
CREATE TABLE IF NOT EXISTS clarion_celebration_content (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES clarion_celebrations(id),
  guest_id TEXT REFERENCES clarion_celebration_guests(id),
  kind TEXT NOT NULL CHECK(kind IN ('update','comment')),
  text TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK(hidden IN (0,1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK((kind='update' AND guest_id IS NULL) OR (kind='comment' AND guest_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_celebration_content_event ON clarion_celebration_content(event_id,kind,created_at DESC);
CREATE TABLE IF NOT EXISTS clarion_celebration_hidden_wishes (
  guest_id TEXT PRIMARY KEY REFERENCES clarion_celebration_guests(id),
  event_id TEXT NOT NULL REFERENCES clarion_celebrations(id),
  hidden_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Additional occasion labels and private invitation story without rewriting the original guest table.
CREATE TABLE IF NOT EXISTS clarion_celebration_profiles (
  event_id TEXT PRIMARY KEY REFERENCES clarion_celebrations(id),
  occasion TEXT NOT NULL CHECK(occasion IN ('birthday','wedding','anniversary','graduation','baby_shower','retirement','memorial','other')),
  story TEXT NOT NULL DEFAULT ''
);
