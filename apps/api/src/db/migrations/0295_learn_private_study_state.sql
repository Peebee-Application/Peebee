-- Additive, optional synced study state. Apply only after explicit database approval.
-- Existing course progress, enrollment and payments are untouched.
CREATE TABLE IF NOT EXISTS learn_study_resume (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  block_id TEXT NOT NULL,
  course_revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id,course_id)
);
CREATE TABLE IF NOT EXISTS learn_study_notes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES learn_courses(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  course_revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id,course_id,lesson_id)
);
