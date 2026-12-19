-- Migration 0212: Peebee Learn full-lesson narration readiness, durable background jobs, and per-revision audio tracking.
-- Apply by hand to D1 before relying on durable per-lesson narration columns.
-- Endpoints guard new columns via hasColumn() so production keeps working cleanly before this migration lands.

-- 1) Course-level narration readiness snapshot (NULL require_complete_narration preserves already-published courses)
ALTER TABLE learn_courses ADD COLUMN require_complete_narration INTEGER;
ALTER TABLE learn_courses ADD COLUMN narration_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE learn_courses ADD COLUMN narration_status TEXT NOT NULL DEFAULT 'not_required';
ALTER TABLE learn_courses ADD COLUMN narration_total_lessons INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_courses ADD COLUMN narration_ready_lessons INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_courses ADD COLUMN narration_failed_lessons INTEGER NOT NULL DEFAULT 0;

-- 2) Per-lesson canonical narration verification & revision tracking (kept separate from preview/caption clips)
ALTER TABLE learn_lessons ADD COLUMN narration_required INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_lessons ADD COLUMN narration_status TEXT NOT NULL DEFAULT 'not_required';
ALTER TABLE learn_lessons ADD COLUMN narration_error TEXT;
ALTER TABLE learn_lessons ADD COLUMN narration_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE learn_lessons ADD COLUMN narration_script_hash TEXT;
ALTER TABLE learn_lessons ADD COLUMN narration_asset_id TEXT;
ALTER TABLE learn_lessons ADD COLUMN narration_language TEXT;
ALTER TABLE learn_lessons ADD COLUMN narration_voice TEXT;
ALTER TABLE learn_lessons ADD COLUMN narration_size_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_lessons ADD COLUMN narration_updated_at TEXT;

-- 3) Durable generation job metadata, lease lock, and payload for server-side recovery & single-lesson retries
ALTER TABLE learn_generation_jobs ADD COLUMN require_complete_narration INTEGER NOT NULL DEFAULT 1;
ALTER TABLE learn_generation_jobs ADD COLUMN narration_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE learn_generation_jobs ADD COLUMN narration_total_lessons INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_generation_jobs ADD COLUMN narration_ready_lessons INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_generation_jobs ADD COLUMN narration_failed_lessons INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_generation_jobs ADD COLUMN running_lock_until TEXT;
ALTER TABLE learn_generation_jobs ADD COLUMN job_payload_json TEXT;

CREATE INDEX IF NOT EXISTS idx_learn_lessons_narration_state ON learn_lessons(course_id, narration_required, narration_status);
CREATE INDEX IF NOT EXISTS idx_learn_generation_jobs_recovery ON learn_generation_jobs(status, running_lock_until);
