-- Migration 0208: Permanent Peebee Course Studio in Peebee Admin.
-- Additive schema for unlimited single/batch Admin course generation, private drafts,
-- explicit review/approval/publishing audit trail, "Course by Peebee" public attribution,
-- and Peebee school assignment on learn_courses.
-- Apply by hand to D1 before deploying; do not apply to production without approval.

ALTER TABLE learn_courses ADD COLUMN is_peebee_authored INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_courses ADD COLUMN school_id TEXT;
ALTER TABLE learn_courses ADD COLUMN created_by_admin_id TEXT;
ALTER TABLE learn_courses ADD COLUMN edited_by_admin_id TEXT;
ALTER TABLE learn_courses ADD COLUMN approved_by_admin_id TEXT;
ALTER TABLE learn_courses ADD COLUMN approved_at TEXT;
ALTER TABLE learn_courses ADD COLUMN published_by_admin_id TEXT;
ALTER TABLE learn_courses ADD COLUMN published_at TEXT;

-- Mark Peebee-owned schools explicitly so Admin Course Studio never alters or exposes third-party educator schools.
ALTER TABLE edu_schools ADD COLUMN is_peebee_school INTEGER NOT NULL DEFAULT 0;

-- Preserve all previously generated Global AI Library seed courses and attribute them to Peebee.
UPDATE learn_courses
SET is_peebee_authored = 1
WHERE slug LIKE 'seed-%';

CREATE TABLE IF NOT EXISTS learn_studio_batches (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  created_by_admin_id TEXT NOT NULL,
  school_id TEXT,
  audience TEXT NOT NULL DEFAULT 'Curious adult reading for themselves',
  learning_goal TEXT NOT NULL DEFAULT '',
  misconceptions TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'English',
  depth TEXT NOT NULL DEFAULT 'standard' CHECK (depth IN ('short', 'standard', 'deep')),
  category TEXT NOT NULL DEFAULT 'General',
  difficulty TEXT NOT NULL DEFAULT 'Beginner',
  include_images INTEGER NOT NULL DEFAULT 1,
  include_audio INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'partial', 'failed')),
  total_items INTEGER NOT NULL DEFAULT 0,
  completed_items INTEGER NOT NULL DEFAULT 0,
  failed_items INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_studio_batch_items (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES learn_studio_batches(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  topic TEXT NOT NULL,
  normalized_topic TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  course_id TEXT REFERENCES learn_courses(id) ON DELETE SET NULL,
  job_id TEXT,
  error_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_learn_courses_peebee_authored
  ON learn_courses(is_peebee_authored, status, visibility, updated_at);
CREATE INDEX IF NOT EXISTS idx_learn_courses_school
  ON learn_courses(school_id, status, visibility);
CREATE INDEX IF NOT EXISTS idx_learn_studio_batches_created
  ON learn_studio_batches(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_learn_studio_batch_items_batch
  ON learn_studio_batch_items(batch_id, position);
