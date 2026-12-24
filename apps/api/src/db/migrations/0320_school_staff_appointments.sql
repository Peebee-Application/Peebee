-- Explicitly appointed institutional staff, distinct from class teaching accounts.
CREATE TABLE IF NOT EXISTS school_staff_appointments (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL REFERENCES edu_schools(id),
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL REFERENCES users(id),
 account_id TEXT NOT NULL REFERENCES users(id),
 -- Coordinator and examiner values are reserved; this release exposes only registrar/bursar invitations.
 role TEXT NOT NULL CHECK(role IN ('registrar','bursar','academic_coordinator','examiner')),
 status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(owner_id!=account_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS school_staff_one_active_appointment ON school_staff_appointments(school_id,environment,owner_id,account_id) WHERE status!='revoked';
CREATE INDEX IF NOT EXISTS school_staff_account_scope ON school_staff_appointments(account_id,environment,status);
CREATE TABLE IF NOT EXISTS school_staff_appointment_audit (
 id TEXT PRIMARY KEY,appointment_id TEXT NOT NULL,school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),revision INTEGER NOT NULL,
 status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS school_staff_binding_immutable BEFORE UPDATE OF school_id,environment,owner_id,account_id,role ON school_staff_appointments
BEGIN SELECT RAISE(ABORT,'immutable school staff appointment'); END;
CREATE TRIGGER IF NOT EXISTS school_staff_appointment_initial BEFORE INSERT ON school_staff_appointments
WHEN NEW.status!='invited' OR NEW.revision!=1 OR NEW.changed_by!=NEW.owner_id
BEGIN SELECT RAISE(ABORT,'invalid initial staff appointment'); END;
CREATE TRIGGER IF NOT EXISTS school_staff_appointment_transition BEFORE UPDATE OF status ON school_staff_appointments
WHEN NOT ((OLD.status='invited' AND NEW.status IN ('accepted','revoked')) OR (OLD.status='accepted' AND NEW.status IN ('verified','revoked')) OR (OLD.status='verified' AND NEW.status='revoked')) OR NEW.revision!=OLD.revision+1 OR (NEW.status='accepted' AND NEW.changed_by!=NEW.account_id) OR (NEW.status IN ('verified','revoked') AND NEW.changed_by!=NEW.owner_id)
BEGIN SELECT RAISE(ABORT,'invalid school staff appointment transition'); END;
CREATE TRIGGER IF NOT EXISTS school_staff_appointment_created AFTER INSERT ON school_staff_appointments
BEGIN INSERT INTO school_staff_appointment_audit(id,appointment_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS school_staff_appointment_changed AFTER UPDATE OF revision ON school_staff_appointments WHEN OLD.revision!=NEW.revision
BEGIN INSERT INTO school_staff_appointment_audit(id,appointment_id,school_id,environment,revision,status,actor_id)
 VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
