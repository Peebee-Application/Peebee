-- Free Groups pilot. Additive and dormant until Admin enables it.
CREATE TABLE IF NOT EXISTS clarion_groups (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  admission TEXT NOT NULL CHECK(admission IN ('open','approval','private')),
  publish_role TEXT NOT NULL CHECK(publish_role IN ('owner','moderator','publisher','member')),
  member_list_visible INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS clarion_group_members (
  group_id TEXT NOT NULL REFERENCES clarion_groups(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK(role IN ('owner','moderator','publisher','member')),
  tier TEXT NOT NULL CHECK(tier IN ('free','standard','vip')),
  status TEXT NOT NULL CHECK(status IN ('pending','active','removed')),
  joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(group_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_clarion_group_members_user ON clarion_group_members(user_id,status);
CREATE TABLE IF NOT EXISTS clarion_group_messages (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES clarion_groups(id),
  user_id TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible' CHECK(status IN ('visible','hidden')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_clarion_group_messages_group ON clarion_group_messages(group_id,created_at DESC);
CREATE TABLE IF NOT EXISTS clarion_group_posts (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES clarion_groups(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('article','announcement','poll','offer')),
  title TEXT NOT NULL, body TEXT NOT NULL, thumbnail TEXT,
  visibility_tier TEXT NOT NULL CHECK(visibility_tier IN ('free','standard','vip')),
  comment_tier TEXT NOT NULL CHECK(comment_tier IN ('free','standard','vip','off')),
  options_json TEXT, offer_quantity INTEGER, offer_reserved INTEGER NOT NULL DEFAULT 0 CHECK(offer_reserved >= 0),
  status TEXT NOT NULL DEFAULT 'visible' CHECK(status IN ('visible','hidden')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_clarion_group_posts_group ON clarion_group_posts(group_id,created_at DESC);
CREATE TABLE IF NOT EXISTS clarion_group_votes (
  post_id TEXT NOT NULL REFERENCES clarion_group_posts(id), user_id TEXT NOT NULL REFERENCES users(id),
  option_index INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(post_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_group_comments (
  id TEXT PRIMARY KEY, post_id TEXT NOT NULL REFERENCES clarion_group_posts(id),
  user_id TEXT NOT NULL REFERENCES users(id), body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible' CHECK(status IN ('visible','hidden')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS clarion_group_reservations (
  post_id TEXT NOT NULL REFERENCES clarion_group_posts(id), user_id TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL CHECK(status IN ('reserved','cancelled')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(post_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_group_audit (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES clarion_groups(id),
  actor_id TEXT NOT NULL REFERENCES users(id), target_id TEXT, action TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
