-- Operational cooperation does not create a second project or grant financial authority.
CREATE TABLE clarion_project_partnerships (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id),
 project_owner_id TEXT NOT NULL REFERENCES users(id), partner_group_id TEXT REFERENCES clarion_groups(id),
 partner_owner_id TEXT REFERENCES users(id), scope TEXT NOT NULL CHECK(scope IN ('coordination','resources')),
 owner_label TEXT NOT NULL, preview_title TEXT NOT NULL, preview_summary TEXT NOT NULL, responsibilities TEXT NOT NULL,
 invitation_hash TEXT UNIQUE NOT NULL, state TEXT NOT NULL CHECK(state IN ('offered','requested','active','revoked','declined')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), resolved_at TEXT
);
CREATE UNIQUE INDEX clarion_project_one_current_partnership ON clarion_project_partnerships(project_id,partner_group_id) WHERE state IN ('requested','active');
CREATE TABLE clarion_project_partner_resources (
 partnership_id TEXT NOT NULL REFERENCES clarion_project_partnerships(id), resource_id TEXT NOT NULL REFERENCES clarion_project_resources(id),
 shared_by TEXT NOT NULL REFERENCES users(id), shared_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(partnership_id,resource_id)
);
-- Use the existing project resource offer exactly once; only add attribution.
CREATE TABLE clarion_project_partner_offers (
 offer_id TEXT PRIMARY KEY REFERENCES clarion_project_resource_offers(id), partnership_id TEXT NOT NULL REFERENCES clarion_project_partnerships(id),
 partner_group_id TEXT NOT NULL REFERENCES clarion_groups(id), resource_label TEXT NOT NULL, resource_unit TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
