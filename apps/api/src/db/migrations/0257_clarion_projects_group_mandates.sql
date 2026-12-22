-- Group mandate is authorization to plan project-specific voluntary financing;
-- it does not authorize debit of a Group, SACCO or personal wallet.
CREATE TABLE clarion_project_group_mandates (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), group_id TEXT NOT NULL REFERENCES clarion_groups(id),
 owner_id TEXT NOT NULL REFERENCES users(id), purpose TEXT NOT NULL, funding_cap_ugx INTEGER NOT NULL CHECK(funding_cap_ugx>0),
 threshold_ugx INTEGER NOT NULL CHECK(threshold_ugx>0), categories_json TEXT NOT NULL, terms TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','approved','declined','cancelled')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), resolved_at TEXT
);
CREATE UNIQUE INDEX clarion_project_group_current_mandate ON clarion_project_group_mandates(project_id) WHERE status IN ('pending','approved');
CREATE TABLE clarion_project_group_mandate_voters (
 mandate_id TEXT NOT NULL REFERENCES clarion_project_group_mandates(id), user_id TEXT NOT NULL REFERENCES users(id),
 group_role TEXT NOT NULL, proposed_role TEXT NOT NULL CHECK(proposed_role IN ('owner','member','manager','approver','treasurer','inspector')),
 decision TEXT CHECK(decision IN ('approve','decline')), voted_at TEXT, PRIMARY KEY(mandate_id,user_id)
);
