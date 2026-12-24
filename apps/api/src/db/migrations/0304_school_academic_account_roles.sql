-- Synthetic school academic identity links. No live child/student account grant.
CREATE TABLE IF NOT EXISTS school_academic_account_roles (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL, account_id TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('student','teacher')),
 admission_id TEXT, class_id TEXT, status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(account_id!=owner_id), CHECK((role='student' AND admission_id IS NOT NULL AND class_id IS NULL) OR (role='teacher' AND admission_id IS NULL AND class_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_student_admission_account ON school_academic_account_roles(school_id,environment,admission_id) WHERE role='student' AND status!='revoked';
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_teacher_class_account ON school_academic_account_roles(school_id,environment,account_id,class_id) WHERE role='teacher' AND status!='revoked';
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_student_account ON school_academic_account_roles(school_id,environment,account_id) WHERE role='student' AND status!='revoked';
CREATE TABLE IF NOT EXISTS school_academic_account_audit (
 id TEXT PRIMARY KEY, role_id TEXT NOT NULL, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 status TEXT NOT NULL, revision INTEGER NOT NULL, actor_id TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_academic_account_invited AFTER INSERT ON school_academic_account_roles BEGIN
 INSERT INTO school_academic_account_audit(id,role_id,school_id,environment,status,revision,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.revision,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_academic_account_transition AFTER UPDATE OF revision ON school_academic_account_roles WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO school_academic_account_audit(id,role_id,school_id,environment,status,revision,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.revision,NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS school_academic_account_binding_immutable BEFORE UPDATE OF school_id,environment,owner_id,account_id,role,admission_id,class_id ON school_academic_account_roles BEGIN
 SELECT RAISE(ABORT,'academic identity link is immutable');
END;
