CREATE TABLE clarion_project_restriction_changes (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), proposed_by TEXT NOT NULL REFERENCES users(id),
 source_category TEXT NOT NULL REFERENCES clarion_project_budget_categories(id), target_category TEXT NOT NULL REFERENCES clarion_project_budget_categories(id),
 source_label TEXT NOT NULL, target_label TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), reason TEXT NOT NULL,
 journal_count INTEGER NOT NULL, group_mandate_id TEXT REFERENCES clarion_project_group_mandates(id),
 state TEXT NOT NULL CHECK(state IN ('pending','applied','declined','cancelled')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), resolved_at TEXT
);
CREATE UNIQUE INDEX clarion_project_one_pending_restriction ON clarion_project_restriction_changes(project_id) WHERE state='pending';
CREATE TABLE clarion_project_restriction_votes (
 change_id TEXT NOT NULL REFERENCES clarion_project_restriction_changes(id), user_id TEXT NOT NULL REFERENCES users(id),
 role_snapshot TEXT NOT NULL, affected_amount INTEGER NOT NULL DEFAULT 0 CHECK(affected_amount>=0),
 decision TEXT CHECK(decision IN ('approve','decline')), voted_at TEXT, PRIMARY KEY(change_id,user_id)
);
-- Original payment records remain unchanged. An effective category is an explicitly
-- authorized allocation of the existing receipt, not another contribution.
CREATE TABLE clarion_project_contribution_allocations (
 contribution_id TEXT PRIMARY KEY REFERENCES clarion_project_contributions(id), restriction TEXT NOT NULL REFERENCES clarion_project_budget_categories(id), change_id TEXT NOT NULL REFERENCES clarion_project_restriction_changes(id)
);
CREATE TABLE clarion_project_allocation_history (
 change_id TEXT NOT NULL REFERENCES clarion_project_restriction_changes(id), contribution_id TEXT NOT NULL REFERENCES clarion_project_contributions(id),
 old_restriction TEXT NOT NULL, new_restriction TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
 recorded_at TEXT NOT NULL DEFAULT(datetime('now')), PRIMARY KEY(change_id,contribution_id)
);
