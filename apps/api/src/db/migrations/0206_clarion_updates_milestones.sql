-- Clarion updates and milestones.
-- A creator's timeline on a Clarion call: photo and video updates, galleries (each photo or video with its own
-- caption), announcements, meeting notes, and the milestones reached. People react to an update or to a single
-- photo or video with an emoji. Causes (campaigns) also keep the milestones their creator set at creation.
-- Safe to apply before the code: the API answers without these tables and only turns the features on once they exist.

ALTER TABLE causes ADD COLUMN milestones_json TEXT;

CREATE TABLE IF NOT EXISTS clarion_updates (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('cause', 'project', 'petition', 'group', 'circle')),
  entity_id TEXT NOT NULL,
  creator_user_id TEXT REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('text', 'announcement', 'meeting', 'media', 'gallery', 'milestone')),
  title TEXT,
  body TEXT,
  media_url TEXT,
  media_type TEXT CHECK (media_type IS NULL OR media_type IN ('image', 'video')),
  media_duration_sec INTEGER,
  milestone_key TEXT,
  milestone_label TEXT,
  milestone_detail TEXT,
  milestone_percent INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clarion_updates_entity ON clarion_updates (entity_type, entity_id, created_at);
-- Each milestone is recorded once per call.
CREATE UNIQUE INDEX IF NOT EXISTS idx_clarion_updates_milestone ON clarion_updates (entity_type, entity_id, milestone_key) WHERE kind = 'milestone';

CREATE TABLE IF NOT EXISTS clarion_update_media (
  id TEXT PRIMARY KEY,
  update_id TEXT NOT NULL REFERENCES clarion_updates(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  url TEXT NOT NULL,
  thumbnail_url TEXT,
  caption TEXT,
  duration_sec INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clarion_update_media_update ON clarion_update_media (update_id, position);

CREATE TABLE IF NOT EXISTS clarion_update_reactions (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL CHECK (target_type IN ('update', 'media')),
  target_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (target_type, target_id, user_id, emoji)
);
CREATE INDEX IF NOT EXISTS idx_clarion_update_reactions_target ON clarion_update_reactions (target_type, target_id);
