-- Migration 0210: Peebee Learn Explorer vs Professional Provider/Admin Studio
-- Additive schema (safe alongside 0208/0209 Admin Course Studio migrations; no column collisions).
-- Do not apply to production without explicit approval.

-- 1. Course origin, generation profile, professional brief/blueprint, review/revisions, rights & withdrawal
ALTER TABLE learn_courses ADD COLUMN origin_mode TEXT NOT NULL DEFAULT 'explorer' CHECK (origin_mode IN ('explorer', 'provider', 'admin'));
ALTER TABLE learn_courses ADD COLUMN generation_profile TEXT NOT NULL DEFAULT 'explorer' CHECK (generation_profile IN ('explorer', 'professional'));
ALTER TABLE learn_courses ADD COLUMN destination_school_id TEXT;
ALTER TABLE learn_courses ADD COLUMN source_exploration_id TEXT;
ALTER TABLE learn_courses ADD COLUMN author_byline TEXT NOT NULL DEFAULT '';
ALTER TABLE learn_courses ADD COLUMN teaching_brief_json TEXT;
ALTER TABLE learn_courses ADD COLUMN blueprint_json TEXT;
ALTER TABLE learn_courses ADD COLUMN about_json TEXT;
ALTER TABLE learn_courses ADD COLUMN review_status TEXT NOT NULL DEFAULT 'not_required' CHECK (review_status IN ('not_required', 'draft', 'pending_review', 'changes_requested', 'approved'));
ALTER TABLE learn_courses ADD COLUMN reviewed_by TEXT;
ALTER TABLE learn_courses ADD COLUMN reviewer_name TEXT;
ALTER TABLE learn_courses ADD COLUMN reviewed_at TEXT;
ALTER TABLE learn_courses ADD COLUMN reviewer_is_independent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_courses ADD COLUMN published_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_courses ADD COLUMN current_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE learn_courses ADD COLUMN live_snapshot_json TEXT;
ALTER TABLE learn_courses ADD COLUMN rights_confirmed_at TEXT;
ALTER TABLE learn_courses ADD COLUMN rights_confirmed_by TEXT;
ALTER TABLE learn_courses ADD COLUMN withdrawal_state TEXT NOT NULL DEFAULT 'active' CHECK (withdrawal_state IN ('active', 'withdrawn_from_sale', 'access_revoked'));
ALTER TABLE learn_courses ADD COLUMN withdrawal_reason TEXT;
ALTER TABLE learn_courses ADD COLUMN refund_guidance TEXT;
ALTER TABLE learn_courses ADD COLUMN allows_minors INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_courses ADD COLUMN minor_safeguards_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_courses ADD COLUMN chat_room_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_courses ADD COLUMN last_correction_note TEXT;
ALTER TABLE learn_courses ADD COLUMN last_corrected_at TEXT;

-- 2. Lesson free preview & uploaded material attachments
ALTER TABLE learn_lessons ADD COLUMN is_free_preview INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_lessons ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE learn_lessons ADD COLUMN teaching_approach TEXT;

-- 3. Extended Provider assessment question types & placement
ALTER TABLE learn_questions ADD COLUMN question_type TEXT NOT NULL DEFAULT 'single' CHECK (question_type IN ('single', 'short_answer', 'fill_blank', 'ordering', 'matching', 'open_ended'));
ALTER TABLE learn_questions ADD COLUMN placement TEXT NOT NULL DEFAULT 'in_lesson' CHECK (placement IN ('in_lesson', 'between_lessons', 'end_of_module', 'final'));
ALTER TABLE learn_questions ADD COLUMN difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard'));
ALTER TABLE learn_questions ADD COLUMN aim TEXT NOT NULL DEFAULT 'recall';
ALTER TABLE learn_questions ADD COLUMN grading_mode TEXT NOT NULL DEFAULT 'auto' CHECK (grading_mode IN ('auto', 'manual'));
ALTER TABLE learn_questions ADD COLUMN accepted_answers_json TEXT;
ALTER TABLE learn_questions ADD COLUMN items_json TEXT;
ALTER TABLE learn_questions ADD COLUMN pairs_json TEXT;

-- 4. Media asset rights confirmation & Admin disputed-asset removal
ALTER TABLE learn_media_assets ADD COLUMN uploaded_by TEXT;
ALTER TABLE learn_media_assets ADD COLUMN rights_confirmed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_media_assets ADD COLUMN rights_confirmed_at TEXT;
ALTER TABLE learn_media_assets ADD COLUMN original_filename TEXT;
ALTER TABLE learn_media_assets ADD COLUMN asset_kind TEXT NOT NULL DEFAULT 'image' CHECK (asset_kind IN ('image', 'video', 'audio', 'document', 'slide_deck'));
ALTER TABLE learn_media_assets ADD COLUMN removed_at TEXT;
ALTER TABLE learn_media_assets ADD COLUMN removed_by TEXT;
ALTER TABLE learn_media_assets ADD COLUMN removal_reason TEXT;

-- 5. Course revisions & expert review audit trail
CREATE TABLE IF NOT EXISTS learn_course_revisions (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  revision_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_review', 'changes_requested', 'approved', 'published')),
  created_by TEXT NOT NULL,
  reviewed_by TEXT,
  reviewer_name TEXT,
  reviewer_is_independent INTEGER NOT NULL DEFAULT 0,
  review_notes TEXT,
  reviewed_at TEXT,
  published_by TEXT,
  published_at TEXT,
  correction_summary TEXT,
  is_significant_correction INTEGER NOT NULL DEFAULT 0,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(course_id, revision_number)
);
CREATE INDEX IF NOT EXISTS idx_learn_course_revisions_course ON learn_course_revisions(course_id, revision_number DESC);

-- 6. Provider Studio subscription entitlements (separate from learner school subscriptions & AI credits)
CREATE TABLE IF NOT EXISTS learn_provider_studio_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
  amount_ugx INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'UGX',
  payment_method TEXT NOT NULL DEFAULT 'wallet',
  payment_ref TEXT,
  starts_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_provider_studio_subs_user ON learn_provider_studio_subscriptions(user_id, status, expires_at DESC);

-- 7. Separate optional premium image AI credit balances & ledger
CREATE TABLE IF NOT EXISTS learn_ai_credit_balances (
  user_id TEXT PRIMARY KEY,
  credits_balance INTEGER NOT NULL DEFAULT 0,
  total_purchased INTEGER NOT NULL DEFAULT 0,
  total_spent INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_ai_credit_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  provider TEXT,
  course_id TEXT,
  reference_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_ai_credit_ledger_user ON learn_ai_credit_ledger(user_id, created_at DESC);

-- 8. Practical finish line tasks & submissions for paid professional courses
CREATE TABLE IF NOT EXISTS learn_practical_tasks (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL UNIQUE REFERENCES learn_courses(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  outcome_statement TEXT NOT NULL,
  instructions TEXT NOT NULL,
  rubric_json TEXT NOT NULL DEFAULT '[]',
  feedback_mode TEXT NOT NULL DEFAULT 'self_check' CHECK (feedback_mode IN ('self_check', 'automated', 'educator_reviewed')),
  sample_scenario TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS learn_practical_submissions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES learn_practical_tasks(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  course_version INTEGER NOT NULL DEFAULT 1,
  submission_text TEXT NOT NULL DEFAULT '',
  artifact_url TEXT,
  self_check_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('draft', 'submitted', 'passed', 'needs_revision')),
  rubric_passed INTEGER NOT NULL DEFAULT 0,
  reviewer_id TEXT,
  reviewer_feedback TEXT,
  reviewed_at TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(task_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_learn_practical_subs_course ON learn_practical_submissions(course_id, status);

-- 9. Explicit Peebee friend shares for free Explorer courses
CREATE TABLE IF NOT EXISTS learn_course_shares (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  shared_by TEXT NOT NULL,
  recipient_user_id TEXT,
  share_channel TEXT NOT NULL DEFAULT 'peebee_friend' CHECK (share_channel IN ('peebee_friend', 'public_link')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_course_shares_course ON learn_course_shares(course_id, recipient_user_id);

-- 10. Idempotent Professional generation job queue (shared by Provider Studio & Admin single/batch/scheduled)
CREATE TABLE IF NOT EXISTS learn_professional_jobs (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE,
  origin_mode TEXT NOT NULL CHECK (origin_mode IN ('provider', 'admin')),
  job_kind TEXT NOT NULL DEFAULT 'single' CHECK (job_kind IN ('single', 'batch_item', 'scheduled')),
  batch_id TEXT,
  schedule_id TEXT,
  requested_by TEXT NOT NULL,
  destination_school_id TEXT,
  course_id TEXT REFERENCES learn_courses(id) ON DELETE SET NULL,
  brief_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'paused', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_prof_jobs_status ON learn_professional_jobs(origin_mode, status, created_at DESC);
