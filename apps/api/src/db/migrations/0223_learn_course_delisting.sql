-- Delisting means no new sales, not revocation of existing study access.
-- Capture the passes active at delisting; later pass purchases do not unlock it.
ALTER TABLE edu_courses ADD COLUMN delisted_at TEXT;

CREATE TABLE IF NOT EXISTS edu_delisted_course_passes (
  course_id TEXT NOT NULL REFERENCES edu_courses(id) ON DELETE CASCADE,
  subscription_id TEXT NOT NULL,
  PRIMARY KEY (course_id, subscription_id)
);
