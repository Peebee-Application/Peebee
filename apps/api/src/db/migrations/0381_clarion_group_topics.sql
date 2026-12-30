-- 0381: Telegram-style Topics for Clarion Group chats.
-- Every group gets a pinned "General" topic (cannot be deleted or closed). Leaders (owner, moderator) can add,
-- rename, reorder, pin, close or delete other topics and choose who may post (everyone or leaders only).
-- Messages gain topic_id; existing messages are backfilled into General. Per-member read position and mute
-- live in clarion_group_topic_state. Manual additive D1 migration; the API guards every topic route with
-- hasTable()/hasColumn() and answers 503 topics_unavailable until this is applied, and the app falls back to
-- the single chat.

CREATE TABLE IF NOT EXISTS clarion_group_topics (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES clarion_groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 32),
  icon TEXT NOT NULL DEFAULT 'chat' CHECK(icon IN ('chat','calendar','savings','market','notice','help','star','tools','farm','book')),
  colour TEXT NOT NULL DEFAULT 'gold' CHECK(colour IN ('gold','green','red','grey')),
  is_general INTEGER NOT NULL DEFAULT 0 CHECK(is_general IN (0,1)),
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK(is_pinned IN (0,1)),
  posting TEXT NOT NULL DEFAULT 'everyone' CHECK(posting IN ('everyone','leaders')),
  is_closed INTEGER NOT NULL DEFAULT 0 CHECK(is_closed IN (0,1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deleted')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_message_at TEXT
);

-- One General topic per group.
CREATE UNIQUE INDEX IF NOT EXISTS idx_clarion_group_topics_general ON clarion_group_topics(group_id) WHERE is_general = 1;
CREATE INDEX IF NOT EXISTS idx_clarion_group_topics_group ON clarion_group_topics(group_id, status, is_pinned, sort_order);

CREATE TABLE IF NOT EXISTS clarion_group_topic_state (
  topic_id TEXT NOT NULL REFERENCES clarion_group_topics(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  group_id TEXT NOT NULL REFERENCES clarion_groups(id) ON DELETE CASCADE,
  last_read_message_id TEXT,
  last_read_at TEXT,
  muted INTEGER NOT NULL DEFAULT 0 CHECK(muted IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(topic_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_clarion_group_topic_state_user ON clarion_group_topic_state(user_id, group_id);

ALTER TABLE clarion_group_messages ADD COLUMN topic_id TEXT REFERENCES clarion_group_topics(id);

-- Voice messages: the audio lives in R2 (binding RIDER_DOCS, key clarion-groups/<group>/voice/<message>.<ext>);
-- body holds "Voice message" so previews and older app builds still read sensibly.
ALTER TABLE clarion_group_messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text';
ALTER TABLE clarion_group_messages ADD COLUMN media_key TEXT;
ALTER TABLE clarion_group_messages ADD COLUMN media_mime TEXT;
ALTER TABLE clarion_group_messages ADD COLUMN media_duration_ms INTEGER;

-- Backfill: a General topic for every existing group (deterministic id, see groupGeneralTopicId()).
INSERT OR IGNORE INTO clarion_group_topics(id, group_id, title, icon, colour, is_general, is_pinned, posting, is_closed, status, sort_order, created_by, last_message_at)
SELECT 'gtopic_general_' || g.id, g.id, 'General', 'chat', 'gold', 1, 1, 'everyone', 0, 'active', 0, g.owner_id,
       (SELECT MAX(x.created_at) FROM clarion_group_messages x WHERE x.group_id = g.id AND x.status = 'visible')
FROM clarion_groups g;

-- Backfill: every existing message belongs to its group's General topic.
UPDATE clarion_group_messages SET topic_id = 'gtopic_general_' || group_id WHERE topic_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_clarion_group_messages_topic ON clarion_group_messages(topic_id, status, created_at DESC, id DESC);
