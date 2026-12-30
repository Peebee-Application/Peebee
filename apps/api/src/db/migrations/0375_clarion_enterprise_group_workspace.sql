-- 0375: Clarion Enterprise Group workspace, Circle environment isolation,
-- inclusion self-attestations (zero NINs/IDs), and Group <-> Circle links.
-- Manual additive D1 migration; all API routes guard with hasTable().

CREATE TABLE IF NOT EXISTS clarion_circle_profiles (
  circle_id TEXT PRIMARY KEY REFERENCES clarion_circles(id) ON DELETE CASCADE,
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox','legacy_review')) DEFAULT 'legacy_review',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_circle_profiles_env
  ON clarion_circle_profiles(environment);

CREATE TABLE IF NOT EXISTS clarion_group_enterprise_profiles (
  group_id TEXT PRIMARY KEY REFERENCES clarion_groups(id) ON DELETE CASCADE,
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  preset_enabled INTEGER NOT NULL DEFAULT 1 CHECK(preset_enabled IN (0,1)),
  district_code TEXT,
  subcounty_label TEXT,
  parish_ward_label TEXT,
  sector_category TEXT NOT NULL,
  registration_status TEXT NOT NULL DEFAULT 'forming' CHECK(registration_status IN ('forming','submitted','registered')),
  registration_reference TEXT,
  checklist_json TEXT NOT NULL DEFAULT '{}',
  updated_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_group_enterprise_env_sector
  ON clarion_group_enterprise_profiles(environment, sector_category, registration_status);

CREATE TABLE IF NOT EXISTS clarion_group_member_inclusion_tags (
  group_id TEXT NOT NULL REFERENCES clarion_groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  cohort_tags_json TEXT NOT NULL DEFAULT '[]',
  household_code_hash TEXT,
  local_id_attested INTEGER NOT NULL DEFAULT 0 CHECK(local_id_attested IN (0,1)),
  attested_by TEXT REFERENCES users(id),
  attested_at TEXT,
  consented_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(group_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clarion_group_inclusion_group
  ON clarion_group_member_inclusion_tags(group_id);

CREATE INDEX IF NOT EXISTS idx_clarion_group_inclusion_household
  ON clarion_group_member_inclusion_tags(group_id, household_code_hash)
  WHERE household_code_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS clarion_group_circle_links (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES clarion_groups(id) ON DELETE CASCADE,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id) ON DELETE CASCADE,
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  linked_by_group_owner TEXT NOT NULL REFERENCES users(id),
  confirmed_by_circle_admin TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','revoked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_at TEXT,
  revoked_at TEXT,
  revoked_by TEXT REFERENCES users(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_clarion_group_circle_link_active
  ON clarion_group_circle_links(group_id, circle_id)
  WHERE status IN ('pending','active');

CREATE INDEX IF NOT EXISTS idx_clarion_group_circle_link_circle
  ON clarion_group_circle_links(circle_id, environment, status);
