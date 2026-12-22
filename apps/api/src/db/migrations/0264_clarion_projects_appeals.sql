-- Invitation-only appeals for already governed Project finance. A contribution
-- carries optional immutable attribution, not a second campaign donation.
CREATE TABLE IF NOT EXISTS clarion_project_appeals (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id),
 owner_id TEXT NOT NULL REFERENCES users(id), group_mandate_id TEXT REFERENCES clarion_project_group_mandates(id), rule_id TEXT NOT NULL REFERENCES clarion_project_finance_rules(id),
 title TEXT NOT NULL, summary TEXT NOT NULL, restriction TEXT NOT NULL,
 target_ugx INTEGER NOT NULL CHECK(target_ugx>0),
 status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),
 created_at TEXT NOT NULL DEFAULT (datetime('now')), closed_at TEXT
);
CREATE TABLE IF NOT EXISTS clarion_project_appeal_invites (
 appeal_id TEXT NOT NULL REFERENCES clarion_project_appeals(id), user_id TEXT NOT NULL REFERENCES users(id),
 invited_at TEXT NOT NULL DEFAULT (datetime('now')), revoked_at TEXT,
 PRIMARY KEY(appeal_id,user_id)
);
ALTER TABLE clarion_project_contributions ADD COLUMN appeal_id TEXT REFERENCES clarion_project_appeals(id);
CREATE INDEX IF NOT EXISTS clarion_project_contributions_appeal ON clarion_project_contributions(appeal_id);
