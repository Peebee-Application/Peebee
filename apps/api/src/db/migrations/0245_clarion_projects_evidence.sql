-- Single-use, scoped supplier response links and separately retained independent milestone inspections.
CREATE TABLE IF NOT EXISTS clarion_project_supplier_invites (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), expense_id TEXT NOT NULL REFERENCES clarion_project_expenses(id),
 issuer_id TEXT NOT NULL REFERENCES users(id), bound_supplier_id TEXT REFERENCES users(id),
 token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, revoked_at TEXT, used_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cproj_supplier_active ON clarion_project_supplier_invites(expense_id) WHERE revoked_at IS NULL AND used_at IS NULL;
CREATE TABLE IF NOT EXISTS clarion_project_supplier_responses (
 id TEXT PRIMARY KEY, invite_id TEXT NOT NULL UNIQUE REFERENCES clarion_project_supplier_invites(id), expense_id TEXT NOT NULL REFERENCES clarion_project_expenses(id),
 responder_id TEXT REFERENCES users(id), identity_kind TEXT NOT NULL CHECK(identity_kind IN ('authenticated_supplier','capability_only')),
 actual_amount INTEGER NOT NULL CHECK(actual_amount>0), actual_quantity INTEGER, actual_unit_price INTEGER, actual_date TEXT NOT NULL,
 transaction_reference TEXT, mismatch INTEGER NOT NULL CHECK(mismatch IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS clarion_project_inspections (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), milestone_id TEXT NOT NULL REFERENCES clarion_project_milestones(id),
 inspector_id TEXT NOT NULL REFERENCES users(id), result TEXT NOT NULL CHECK(result IN ('accepted','rejected')), evidence TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE clarion_project_spending_requests ADD COLUMN requires_inspection INTEGER NOT NULL DEFAULT 0 CHECK(requires_inspection IN (0,1));

ALTER TABLE clarion_project_expenses ADD COLUMN duplicate_reference_flag INTEGER NOT NULL DEFAULT 0 CHECK(duplicate_reference_flag IN (0,1));
