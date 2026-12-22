-- Binding is to project-specific NEW voluntary sandbox contributions only.
-- Never references a Group wallet, membership fee balance or Circle savings.
CREATE TABLE clarion_project_group_finance_bindings (
 project_id TEXT PRIMARY KEY REFERENCES clarion_projects(id),
 mandate_id TEXT NOT NULL UNIQUE REFERENCES clarion_project_group_mandates(id),
 initial_mandate_id TEXT NOT NULL REFERENCES clarion_project_group_mandates(id),
 bound_at TEXT NOT NULL DEFAULT(datetime('now'))
);
ALTER TABLE clarion_project_spending_requests ADD COLUMN group_mandate_id TEXT REFERENCES clarion_project_group_mandates(id);
