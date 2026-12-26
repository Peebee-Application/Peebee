-- Clarion Groups hardening: additive offer pickup/handover lifecycle columns and table.
-- Safe to apply after 0303_clarion_groups_functional.sql. Code checks hasTable/hasColumn before use.

ALTER TABLE clarion_group_posts ADD COLUMN offer_pickup_location TEXT;
ALTER TABLE clarion_group_posts ADD COLUMN offer_closes_at TEXT;
ALTER TABLE clarion_group_posts ADD COLUMN offer_limit_per_member INTEGER NOT NULL DEFAULT 1;
ALTER TABLE clarion_group_posts ADD COLUMN offer_collected INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS clarion_group_reservation_handovers (
  post_id TEXT NOT NULL REFERENCES clarion_group_posts(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity > 0),
  handover_status TEXT NOT NULL DEFAULT 'reserved' CHECK(handover_status IN ('reserved','ready','collected','cancelled','expired','no_show')),
  ready_at TEXT,
  collected_at TEXT,
  confirmed_by TEXT REFERENCES users(id),
  discrepancy_note TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clarion_group_handovers_post_status
  ON clarion_group_reservation_handovers(post_id, handover_status);
