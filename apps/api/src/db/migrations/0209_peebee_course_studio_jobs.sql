-- Migration 0209: Peebee Course Studio recurring scheduled generation jobs.
-- Durable scheduler tables for daily/weekdays/weekly course generation in a visible timezone
-- (default Africa/Kampala), persisted per-topic state, run history, overlap lock, and run limits.
-- Apply by hand to D1 after 0208; do not apply to production without approval.

CREATE TABLE IF NOT EXISTS learn_studio_scheduled_jobs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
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
  courses_per_run INTEGER NOT NULL DEFAULT 1,
  max_courses_per_day INTEGER NOT NULL DEFAULT 5,
  schedule_kind TEXT NOT NULL DEFAULT 'daily' CHECK (schedule_kind IN ('daily', 'weekdays', 'weekly')),
  schedule_time TEXT NOT NULL DEFAULT '08:00',
  schedule_weekday INTEGER NOT NULL DEFAULT 1 CHECK (schedule_weekday >= 1 AND schedule_weekday <= 7),
  timezone TEXT NOT NULL DEFAULT 'Africa/Kampala',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'exhausted', 'error')),
  status_reason TEXT,
  next_run_at TEXT,
  last_run_at TEXT,
  running_lock_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_studio_scheduled_topics (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES learn_studio_scheduled_jobs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  topic TEXT NOT NULL,
  normalized_topic TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  course_id TEXT REFERENCES learn_courses(id) ON DELETE SET NULL,
  last_run_id TEXT,
  error_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (job_id, normalized_topic)
);

CREATE TABLE IF NOT EXISTS learn_studio_scheduled_runs (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES learn_studio_scheduled_jobs(id) ON DELETE CASCADE,
  trigger_kind TEXT NOT NULL DEFAULT 'scheduled' CHECK (trigger_kind IN ('scheduled', 'manual', 'retry')),
  triggered_by_admin_id TEXT,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'partial', 'failed', 'skipped')),
  planned_count INTEGER NOT NULL DEFAULT 0,
  completed_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_learn_sched_jobs_due
  ON learn_studio_scheduled_jobs(status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_learn_sched_topics_job
  ON learn_studio_scheduled_topics(job_id, status, position);
CREATE INDEX IF NOT EXISTS idx_learn_sched_runs_job
  ON learn_studio_scheduled_runs(job_id, started_at DESC);
