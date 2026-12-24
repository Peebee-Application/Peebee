CREATE TABLE IF NOT EXISTS clarion_group_post_likes (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clarion_group_post_likes_post
  ON clarion_group_post_likes(post_id);

CREATE TABLE IF NOT EXISTS clarion_group_notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  type TEXT NOT NULL,
  actor_id TEXT,
  target_kind TEXT,
  target_id TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_group_notifications_user_unread
  ON clarion_group_notifications(user_id, read_at, created_at DESC);

ALTER TABLE clarion_group_posts ADD COLUMN pickup_date TEXT;
ALTER TABLE clarion_group_posts ADD COLUMN pickup_time TEXT CHECK(pickup_time IN ('morning','afternoon','evening'));

ALTER TABLE clarion_group_reports ADD COLUMN escalated_at TEXT;
ALTER TABLE clarion_group_reports ADD COLUMN escalated_by TEXT;
