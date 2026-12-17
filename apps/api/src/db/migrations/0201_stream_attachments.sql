-- Attach to stream: items a creator pins to an uploaded video or a live stream (products, dishes, services,
-- public Clarion campaigns, projects, petitions and groups), each shown to viewers with its own button.
-- A live stream is a post (live_sessions.post_id), so one ordered list per post covers both; the host
-- replaces the list while live and viewers pick it up on their next poll. The admin rules (most items per
-- post, product button label, whose items may be attached, private circles) live in the Channels settings
-- (settings.channels_config → attachments), defaulting to 2 items, "Buy", any seller and public items only.
CREATE TABLE IF NOT EXISTS post_attachments (
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 9),
  item_type TEXT NOT NULL CHECK (item_type IN ('product', 'dish', 'service', 'campaign', 'project', 'petition', 'group', 'circle')),
  item_id TEXT NOT NULL,
  -- Optional wording override; when null the button follows the item type and the admin's product label.
  cta_label TEXT,
  attached_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (post_id, position),
  UNIQUE (post_id, item_type, item_id)
);
CREATE INDEX IF NOT EXISTS idx_post_attachments_item ON post_attachments (item_type, item_id);
