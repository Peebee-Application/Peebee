-- Clarion engagement: likes, shares and comments on Clarion calls, and who may comment.
-- entity_type names the kind of call ('cause' for campaigns and projects today; 'petition', 'group' and
-- 'circle' are reserved for when those calls are stored), entity_id is that call's id.

CREATE TABLE IF NOT EXISTS clarion_likes (
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (entity_type, entity_id, user_id)
);

-- One row per share. Guests can share a public call too, so user_id may be empty.
CREATE TABLE IF NOT EXISTS clarion_shares (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  user_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clarion_shares_entity ON clarion_shares (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS clarion_comments (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  -- The supporter badge earned when the comment was written: Donated, Signed, Member or Contributor.
  took_action_label TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clarion_comments_entity ON clarion_comments (entity_type, entity_id, created_at);

-- Who can comment on a campaign or project: anyone signed in to Peebee, or only people who gave.
ALTER TABLE causes ADD COLUMN comment_policy TEXT NOT NULL DEFAULT 'public' CHECK (comment_policy IN ('public', 'supporters_only'));
