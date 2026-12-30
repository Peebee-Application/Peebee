-- 0380: Unified Groups vs Groups Pro tiers (with Admin-toggleable payments, default OFF)
-- and Group-Owned Circles (active Group members automatically see the Circle tab;
-- one-tap rule acceptance instead of a second invitation list).
-- Manual additive D1 migration; all API routes guard with hasTable().

CREATE TABLE IF NOT EXISTS clarion_group_tiers (
  group_id TEXT PRIMARY KEY REFERENCES clarion_groups(id) ON DELETE CASCADE,
  group_tier TEXT NOT NULL DEFAULT 'standard' CHECK(group_tier IN ('standard','pro')),
  billing_status TEXT NOT NULL DEFAULT 'free' CHECK(billing_status IN ('free','trial','active','past_due','paused')),
  billing_cycle TEXT CHECK(billing_cycle IN ('monthly','annual')),
  trial_ends_at TEXT,
  paid_through_at TEXT,
  updated_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_group_tiers_tier
  ON clarion_group_tiers(group_tier, billing_status);

CREATE TABLE IF NOT EXISTS clarion_group_owned_circles (
  group_id TEXT PRIMARY KEY REFERENCES clarion_groups(id) ON DELETE CASCADE,
  circle_id TEXT NOT NULL UNIQUE REFERENCES clarion_circles(id) ON DELETE CASCADE,
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  created_by TEXT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_group_owned_circles_env
  ON clarion_group_owned_circles(environment, status);

CREATE TABLE IF NOT EXISTS clarion_group_pro_rule_acceptances (
  group_id TEXT NOT NULL REFERENCES clarion_groups(id) ON DELETE CASCADE,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  accepted_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(group_id, circle_id, user_id)
);
