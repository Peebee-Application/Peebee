-- Synthetic Uganda Sprouts only. No real staff/child credentials or custody.
CREATE TABLE IF NOT EXISTS sprouts_staff_memberships (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 staff_id TEXT NOT NULL,
 owner_id TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role='caregiver'),
 status TEXT NOT NULL CHECK(status IN ('invited','accepted','verified','revoked')),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 invited_at TEXT NOT NULL DEFAULT(datetime('now')),
 updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 decision_by TEXT NOT NULL,
 CHECK(staff_id!=owner_id),
 UNIQUE(school_id,environment,staff_id)
);
CREATE INDEX IF NOT EXISTS idx_sprouts_staff_account ON sprouts_staff_memberships(staff_id,environment,status);
CREATE TABLE IF NOT EXISTS sprouts_responsibility (
 visit_id TEXT PRIMARY KEY REFERENCES sprouts_care_visits(id),
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 current_member_id TEXT REFERENCES sprouts_staff_memberships(id),
 proposed_member_id TEXT REFERENCES sprouts_staff_memberships(id),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),
 changed_by TEXT NOT NULL,
 changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE IF NOT EXISTS sprouts_staff_audit (
 id TEXT PRIMARY KEY,
 school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),
 object_id TEXT NOT NULL,
 action TEXT NOT NULL,
 actor_id TEXT NOT NULL,
 revision INTEGER NOT NULL,
 prior_member_id TEXT,
 current_member_id TEXT,
 proposed_member_id TEXT,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS sprouts_staff_insert_audit AFTER INSERT ON sprouts_staff_memberships
BEGIN
 INSERT INTO sprouts_staff_audit(id,school_id,environment,object_id,action,actor_id,revision)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.id,NEW.status,NEW.decision_by,NEW.revision);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_staff_update_audit AFTER UPDATE OF status ON sprouts_staff_memberships
WHEN NEW.status!=OLD.status
BEGIN
 INSERT INTO sprouts_staff_audit(id,school_id,environment,object_id,action,actor_id,revision)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.id,NEW.status,NEW.decision_by,NEW.revision);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_responsibility_insert_audit AFTER INSERT ON sprouts_responsibility
BEGIN
 INSERT INTO sprouts_staff_audit(id,school_id,environment,object_id,action,actor_id,revision,current_member_id,proposed_member_id)
 VALUES(NEW.visit_id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.visit_id,'responsibility_proposed',NEW.changed_by,NEW.revision,NEW.current_member_id,NEW.proposed_member_id);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_responsibility_update_audit AFTER UPDATE OF revision ON sprouts_responsibility
WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO sprouts_staff_audit(id,school_id,environment,object_id,action,actor_id,revision,prior_member_id,current_member_id,proposed_member_id)
 VALUES(NEW.visit_id||'-'||NEW.revision,NEW.school_id,NEW.environment,NEW.visit_id,
 CASE WHEN NEW.proposed_member_id IS NOT NULL THEN 'responsibility_proposed'
 WHEN NEW.current_member_id IS NULL THEN 'owner_resumed' ELSE 'responsibility_accepted' END,
 NEW.changed_by,NEW.revision,OLD.current_member_id,NEW.current_member_id,NEW.proposed_member_id);
END;
