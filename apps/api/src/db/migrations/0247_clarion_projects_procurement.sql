CREATE TABLE clarion_project_procurements (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), requester_id TEXT NOT NULL REFERENCES users(id),
 purpose TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0), unit TEXT NOT NULL, milestone_id TEXT REFERENCES clarion_project_milestones(id),
 selected_quote_id TEXT, selection_reason TEXT, selected_by TEXT REFERENCES users(id), selected_at TEXT, created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE clarion_project_quotes (
 id TEXT PRIMARY KEY, procurement_id TEXT NOT NULL REFERENCES clarion_project_procurements(id), supplier TEXT NOT NULL,
 unit_price_ugx INTEGER NOT NULL CHECK(unit_price_ugx>0), total_ugx INTEGER NOT NULL CHECK(total_ugx>0), valid_until TEXT NOT NULL,
 delivery_date TEXT, terms TEXT NOT NULL, submitted_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE clarion_project_documents (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), subject_kind TEXT NOT NULL CHECK(subject_kind IN ('expense','milestone','quote')),
 subject_id TEXT NOT NULL, uploaded_by TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, mime TEXT NOT NULL, size_bytes INTEGER NOT NULL,
 sha256 TEXT NOT NULL, storage_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(project_id,subject_kind,subject_id,sha256)
);
CREATE INDEX clarion_project_procurement_by_project ON clarion_project_procurements(project_id);
CREATE INDEX clarion_project_quote_by_procurement ON clarion_project_quotes(procurement_id);
CREATE INDEX clarion_project_document_by_subject ON clarion_project_documents(project_id,subject_kind,subject_id);
CREATE TABLE clarion_project_revisions (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), proposed_by TEXT NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK(kind IN ('budget_cap','member_role')), target_id TEXT NOT NULL, old_value TEXT NOT NULL, new_value TEXT NOT NULL,
 reason TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','applied','declined','cancelled')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), resolved_at TEXT
);
CREATE UNIQUE INDEX clarion_project_one_pending_revision ON clarion_project_revisions(project_id) WHERE status='pending';
CREATE TABLE clarion_project_revision_votes (
 revision_id TEXT NOT NULL REFERENCES clarion_project_revisions(id), user_id TEXT NOT NULL REFERENCES users(id), role_snapshot TEXT NOT NULL,
 decision TEXT CHECK(decision IN ('approve','decline')), decided_at TEXT, PRIMARY KEY(revision_id,user_id)
);
