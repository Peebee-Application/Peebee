-- Supervised case tracking only. No recovery record grants ownership,
-- rewrites contribution terms, or authorizes a payment.
CREATE TABLE IF NOT EXISTS clarion_project_recovery_cases (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id),
 claimant_id TEXT NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL, original_contributed INTEGER NOT NULL CHECK(original_contributed>0),
 original_refunded INTEGER NOT NULL CHECK(original_refunded>=0),
 original_pending INTEGER NOT NULL CHECK(original_pending>=0),
 original_authority_valid INTEGER NOT NULL CHECK(original_authority_valid IN (0,1)),
 original_balanced INTEGER NOT NULL CHECK(original_balanced IN (0,1)),
 state TEXT NOT NULL DEFAULT 'submitted' CHECK(state IN ('submitted','under_review','awaiting_authority','referred','verified_existing_resolution')),
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS clarion_project_recovery_open ON clarion_project_recovery_cases(project_id,claimant_id) WHERE state!='verified_existing_resolution';
CREATE TABLE IF NOT EXISTS clarion_project_recovery_events (
 id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES clarion_project_recovery_cases(id),
 reviewer_id TEXT NOT NULL REFERENCES users(id), state TEXT NOT NULL,
 reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS clarion_project_recovery_events_case ON clarion_project_recovery_events(case_id,created_at);
