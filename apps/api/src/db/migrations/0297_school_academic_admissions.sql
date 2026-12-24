-- Sandbox institutional readiness and academic admissions, separate from course sales.
-- No real child profiles, personal records, payments, tuition, or access changes.
CREATE TABLE IF NOT EXISTS school_pilot_profiles (
  school_id TEXT NOT NULL REFERENCES edu_schools(id) ON DELETE CASCADE,
  environment TEXT NOT NULL CHECK(environment='sandbox'),
  revision INTEGER NOT NULL CHECK(revision > 0),
  country_code TEXT NOT NULL CHECK(length(country_code)=2),
  campus_label TEXT NOT NULL,
  stages TEXT NOT NULL,
  delivery_models TEXT NOT NULL,
  enrolment_limit INTEGER NOT NULL CHECK(enrolment_limit BETWEEN 1 AND 1000000),
  status TEXT NOT NULL CHECK(status IN ('candidate','pilot_approved','paused')),
  reviewed_by TEXT NOT NULL,
  reviewed_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(school_id,environment)
);
CREATE TABLE IF NOT EXISTS school_academic_admissions (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK(environment='sandbox'),
  learner_ref TEXT NOT NULL CHECK(learner_ref GLOB 'DEMO-*'),
  stage TEXT NOT NULL CHECK(stage IN ('sprouts','foundations','academy','compass')),
  delivery_model TEXT NOT NULL CHECK(delivery_model IN ('physical','virtual','rotating_hybrid')),
  term_label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'applied' CHECK(status IN ('applied','enrolled','declined','withdrawn','completed')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  actor_id TEXT NOT NULL,
  accepted_offer_id TEXT,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  updated_at TEXT NOT NULL DEFAULT(datetime('now')),
  UNIQUE(school_id,environment,learner_ref,term_label),
  FOREIGN KEY(school_id,environment) REFERENCES school_pilot_profiles(school_id,environment) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_school_academic_admissions_roster ON school_academic_admissions(school_id,environment,status,learner_ref);
CREATE TABLE IF NOT EXISTS school_academic_admission_events (
  admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id) ON DELETE CASCADE,
  school_id TEXT NOT NULL,
  environment TEXT NOT NULL CHECK(environment='sandbox'),
  revision INTEGER NOT NULL,
  previous_status TEXT,
  status TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT(datetime('now')),
  PRIMARY KEY(admission_id,revision)
);
CREATE TRIGGER IF NOT EXISTS school_admission_created AFTER INSERT ON school_academic_admissions
BEGIN
  INSERT INTO school_academic_admission_events(admission_id,school_id,environment,revision,previous_status,status,actor_id)
  VALUES(NEW.id,NEW.school_id,NEW.environment,NEW.revision,NULL,NEW.status,NEW.actor_id);
END;
CREATE TRIGGER IF NOT EXISTS school_admission_transition AFTER UPDATE OF status ON school_academic_admissions
WHEN NEW.status != OLD.status
BEGIN
  INSERT INTO school_academic_admission_events(admission_id,school_id,environment,revision,previous_status,status,actor_id)
  VALUES(NEW.id,NEW.school_id,NEW.environment,NEW.revision,OLD.status,NEW.status,NEW.actor_id);
END;
ALTER TABLE school_subscription_offers ADD COLUMN count_basis TEXT NOT NULL DEFAULT 'planned' CHECK(count_basis IN ('planned','sandbox_roster'));
