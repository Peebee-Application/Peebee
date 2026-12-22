-- Additive Group profiles and member-chosen reporting; no changes or backfill to free Groups tables.
CREATE TABLE IF NOT EXISTS clarion_group_profiles (
 group_id TEXT PRIMARY KEY REFERENCES clarion_groups(id),
 cover TEXT,
 environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')) DEFAULT 'live'
);
CREATE TABLE IF NOT EXISTS clarion_group_reports (
 id TEXT PRIMARY KEY,
 group_id TEXT NOT NULL REFERENCES clarion_groups(id),
 reporter_id TEXT NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK(kind IN ('message','post','comment')),
 target_id TEXT NOT NULL,
 scope TEXT NOT NULL CHECK(scope IN ('group','platform')),
 reason TEXT NOT NULL,
 snapshot TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','actioned','dismissed')),
 reviewed_by TEXT REFERENCES users(id),
 reviewed_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(group_id,reporter_id,kind,target_id,scope)
);
CREATE INDEX IF NOT EXISTS idx_group_reports_queue ON clarion_group_reports(environment,scope,status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_reports_group ON clarion_group_reports(group_id,scope,status);
CREATE TABLE IF NOT EXISTS clarion_group_invites (
 group_id TEXT NOT NULL REFERENCES clarion_groups(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 invited_by TEXT NOT NULL REFERENCES users(id),
 status TEXT NOT NULL CHECK(status IN ('pending','accepted','revoked')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(group_id,user_id)
);
