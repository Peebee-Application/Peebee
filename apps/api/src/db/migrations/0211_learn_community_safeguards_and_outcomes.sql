-- Migration 0211: Peebee Learn Private Feedback, Verified Public Reviews, Course/Lesson Q&A,
-- Problem Reporting & Corrections, Shared Course Chat + Minor Safeguards, and Privacy-Safe Outcome Analytics.
-- Do not apply to production without explicit approval.

-- 1. Upgrade learn_course_ratings for opt-in public reviews with verified_buyer & moderation
ALTER TABLE learn_course_ratings ADD COLUMN course_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE learn_course_ratings ADD COLUMN verified_buyer INTEGER NOT NULL DEFAULT 0;
ALTER TABLE learn_course_ratings ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'visible' CHECK (moderation_status IN ('visible', 'flagged', 'hidden'));
ALTER TABLE learn_course_ratings ADD COLUMN updated_at TEXT NOT NULL DEFAULT (datetime('now'));

-- 2. Private learner feedback (separate from public reviews, version-linked, staff-only)
CREATE TABLE IF NOT EXISTS learn_private_feedback (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  course_version INTEGER NOT NULL DEFAULT 1,
  what_learned TEXT NOT NULL DEFAULT '',
  what_can_do_now TEXT NOT NULL DEFAULT '',
  what_was_unclear TEXT NOT NULL DEFAULT '',
  public_permission_granted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(course_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_learn_private_feedback_course ON learn_private_feedback(course_id, course_version);

-- 3. Course & lesson threaded Q&A + instructor inbox
CREATE TABLE IF NOT EXISTS learn_qa_questions (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES learn_lessons(id) ON DELETE SET NULL,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered', 'closed')),
  accepted_answer_id TEXT,
  is_pinned_to_lesson INTEGER NOT NULL DEFAULT 0,
  pinned_by TEXT,
  pinned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_qa_questions_course ON learn_qa_questions(course_id, lesson_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS learn_qa_answers (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES learn_qa_questions(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  is_staff_reply INTEGER NOT NULL DEFAULT 0,
  is_accepted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_qa_answers_question ON learn_qa_answers(question_id, created_at ASC);

-- 4. Report a problem & course correction notifications (separate from feedback/reviews)
CREATE TABLE IF NOT EXISTS learn_problem_reports (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  lesson_id TEXT REFERENCES learn_lessons(id) ON DELETE SET NULL,
  course_version INTEGER NOT NULL DEFAULT 1,
  reporter_id TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'factual_error' CHECK (category IN ('factual_error', 'broken_media', 'misleading_claim', 'copyright', 'safety', 'other')),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'triaged', 'resolved', 'dismissed')),
  triaged_by TEXT,
  resolution_note TEXT,
  resolved_revision INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_problem_reports_course ON learn_problem_reports(course_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS learn_course_notifications (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('significant_correction', 'qa_answer', 'withdrawal', 'chat_mention')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  revision_number INTEGER,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_course_notifications_user ON learn_course_notifications(user_id, read_at, created_at DESC);

-- 5. Shared course chat room (persistent history, mute, block, report, minor safeguards)
CREATE TABLE IF NOT EXISTS learn_course_chat_messages (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL,
  sender_role TEXT NOT NULL DEFAULT 'learner' CHECK (sender_role IN ('learner', 'instructor', 'school_staff', 'admin')),
  sender_display_name TEXT NOT NULL DEFAULT 'Learner',
  body TEXT NOT NULL,
  moderation_status TEXT NOT NULL DEFAULT 'visible' CHECK (moderation_status IN ('visible', 'pending_review', 'removed')),
  moderated_by TEXT,
  moderation_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_course_chat_course ON learn_course_chat_messages(course_id, created_at ASC);

CREATE TABLE IF NOT EXISTS learn_course_chat_mutes (
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  muted INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (course_id, user_id)
);

CREATE TABLE IF NOT EXISTS learn_course_chat_blocks (
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  blocker_id TEXT NOT NULL,
  blocked_user_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (course_id, blocker_id, blocked_user_id)
);

CREATE TABLE IF NOT EXISTS learn_course_chat_reports (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES learn_course_chat_messages(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  actioned_by TEXT,
  action_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_chat_reports_course ON learn_course_chat_reports(course_id, status);

-- 6. Privacy-safe outcomes analytics (strictly NO feedback text, submissions, chat content, or PII)
CREATE TABLE IF NOT EXISTS learn_outcome_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL CHECK (event_type IN ('exploration_completed', 'paid_preview_viewed', 'course_purchased', 'practical_task_completed', 'rubric_passed')),
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  origin_mode TEXT NOT NULL CHECK (origin_mode IN ('explorer', 'provider', 'admin')),
  topic_slug TEXT NOT NULL DEFAULT '',
  course_version INTEGER NOT NULL DEFAULT 1,
  rubric_passed INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_learn_outcome_events_course ON learn_outcome_events(course_id, event_type, created_at DESC);
