-- Separate verified academic guardian links; no legal custody or live child identity assertion.
DROP INDEX IF EXISTS idx_school_student_account;
CREATE INDEX IF NOT EXISTS idx_school_student_account_history ON school_academic_account_roles(school_id,environment,account_id,admission_id) WHERE role='student' AND status!='revoked';
CREATE TABLE IF NOT EXISTS school_academic_guardian_links (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),owner_id TEXT NOT NULL,
 admission_id TEXT NOT NULL REFERENCES school_academic_admissions(id),account_id TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),CHECK(owner_id!=account_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_academic_guardian_active ON school_academic_guardian_links(school_id,environment,owner_id,admission_id,account_id) WHERE status!='revoked';
CREATE TABLE IF NOT EXISTS school_academic_guardian_audit(id TEXT PRIMARY KEY,link_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TRIGGER IF NOT EXISTS school_guardian_invited AFTER INSERT ON school_academic_guardian_links BEGIN
 INSERT INTO school_academic_guardian_audit(id,link_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_guardian_transition AFTER UPDATE OF revision ON school_academic_guardian_links WHEN OLD.revision!=NEW.revision BEGIN
 INSERT INTO school_academic_guardian_audit(id,link_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_guardian_scope BEFORE UPDATE OF school_id,environment,owner_id,admission_id,account_id ON school_academic_guardian_links BEGIN
 SELECT RAISE(ABORT,'immutable academic guardian scope');
END;
-- Permit a new term only for the same stable institutional person reference, never a different person.
CREATE TRIGGER IF NOT EXISTS school_student_continuity BEFORE INSERT ON school_academic_account_roles WHEN NEW.role='student' AND NEW.status!='revoked' BEGIN
 SELECT RAISE(ABORT,'student identity continuity conflict') WHERE EXISTS(SELECT 1 FROM school_academic_account_roles m JOIN school_academic_admissions prior ON prior.id=m.admission_id JOIN school_academic_admissions next ON next.id=NEW.admission_id WHERE m.school_id=NEW.school_id AND m.environment=NEW.environment AND m.owner_id=NEW.owner_id AND m.role='student' AND m.status!='revoked' AND ((m.account_id=NEW.account_id AND prior.learner_ref!=next.learner_ref) OR (m.account_id!=NEW.account_id AND prior.learner_ref=next.learner_ref)));
 SELECT RAISE(ABORT,'student cannot be own guardian') WHERE EXISTS(SELECT 1 FROM school_academic_guardian_links g JOIN school_academic_admissions prior ON prior.id=g.admission_id JOIN school_academic_admissions next ON next.id=NEW.admission_id WHERE g.school_id=NEW.school_id AND g.environment=NEW.environment AND g.owner_id=NEW.owner_id AND g.status!='revoked' AND g.account_id=NEW.account_id AND prior.learner_ref=next.learner_ref);
END;
CREATE TRIGGER IF NOT EXISTS school_guardian_not_self BEFORE INSERT ON school_academic_guardian_links BEGIN
 SELECT RAISE(ABORT,'student cannot be own guardian') WHERE EXISTS(SELECT 1 FROM school_academic_account_roles m JOIN school_academic_admissions prior ON prior.id=m.admission_id JOIN school_academic_admissions next ON next.id=NEW.admission_id WHERE m.school_id=NEW.school_id AND m.environment=NEW.environment AND m.owner_id=NEW.owner_id AND m.status!='revoked' AND m.role='student' AND m.account_id=NEW.account_id AND prior.learner_ref=next.learner_ref);
END;
