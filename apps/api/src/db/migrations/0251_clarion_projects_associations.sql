CREATE TABLE clarion_project_association_plans (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), kind TEXT NOT NULL CHECK(kind IN ('celebration','circle')),
 label TEXT NOT NULL, purpose TEXT NOT NULL, source_id TEXT, state TEXT NOT NULL CHECK(state IN ('planned','linked','withdrawn')),
 created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now')), withdrawn_at TEXT
);
CREATE UNIQUE INDEX clarion_project_association_live_source ON clarion_project_association_plans(kind,source_id) WHERE state='linked' AND source_id IS NOT NULL;
CREATE TABLE clarion_project_order_evidence (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), order_id TEXT NOT NULL REFERENCES orders(id),
 linked_by TEXT NOT NULL REFERENCES users(id), purpose TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')), withdrawn_at TEXT
);
CREATE UNIQUE INDEX clarion_project_order_active_once ON clarion_project_order_evidence(order_id) WHERE withdrawn_at IS NULL;
CREATE TABLE clarion_project_institution_claims (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), applicant_id TEXT NOT NULL REFERENCES users(id),
 organization_label TEXT NOT NULL, public_reference TEXT NOT NULL, authority_explanation TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('pending','sandbox_approved','declined','revoked')), reviewer_id TEXT REFERENCES users(id),
 review_reason TEXT, created_at TEXT NOT NULL DEFAULT(datetime('now')), reviewed_at TEXT
);
CREATE UNIQUE INDEX clarion_project_claim_current ON clarion_project_institution_claims(project_id) WHERE state IN ('pending','sandbox_approved');
CREATE TABLE clarion_project_institution_reports (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), claim_id TEXT NOT NULL REFERENCES clarion_project_institution_claims(id),
 author_id TEXT NOT NULL REFERENCES users(id), report_date TEXT NOT NULL, body TEXT NOT NULL, public_reference TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
