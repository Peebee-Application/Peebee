-- Additive migration 0294 (formerly 0293; filename collision with rideshare): Clarion Projects sub-milestone tasks and Peebee Work job evidence links.
-- Applied by hand to live D1; all API routes guard these tables with hasTable().

CREATE TABLE IF NOT EXISTS clarion_project_tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES clarion_projects(id),
  milestone_id TEXT NOT NULL REFERENCES clarion_project_milestones(id),
  title TEXT NOT NULL,
  assignee_id TEXT REFERENCES users(id),
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done', 'blocked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clarion_project_tasks_project
  ON clarion_project_tasks(project_id, milestone_id, status);

CREATE INDEX IF NOT EXISTS idx_clarion_project_tasks_assignee
  ON clarion_project_tasks(assignee_id, status) WHERE assignee_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS clarion_project_work_evidence (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES clarion_projects(id),
  work_job_id TEXT NOT NULL REFERENCES work_jobs(id),
  linked_by TEXT NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL,
  withdrawn_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_clarion_project_work_evidence_active
  ON clarion_project_work_evidence(project_id, work_job_id) WHERE withdrawn_at IS NULL;
