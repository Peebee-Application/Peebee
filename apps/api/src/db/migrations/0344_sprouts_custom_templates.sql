-- Fictional, school-private adult-guided activity versions. No real child data.
CREATE TABLE IF NOT EXISTS sprouts_custom_templates (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL, author_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 author_id TEXT NOT NULL, request_id TEXT NOT NULL, previous_id TEXT REFERENCES sprouts_custom_templates(id),
 version INTEGER NOT NULL CHECK(version>=1), content_json TEXT NOT NULL CHECK(json_valid(content_json) AND json_type(content_json)='object'),
 status TEXT NOT NULL CHECK(status IN('proposed','approved','rejected','archived')), changed_by TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT(datetime('now')), changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(author_id!=owner_id), UNIQUE(school_id,environment,author_id,request_id), UNIQUE(previous_id)
);
CREATE INDEX IF NOT EXISTS sprouts_custom_school_status ON sprouts_custom_templates(school_id,environment,status);
CREATE TABLE IF NOT EXISTS sprouts_custom_template_audit(
 id TEXT PRIMARY KEY,template_id TEXT NOT NULL REFERENCES sprouts_custom_templates(id),school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'),status TEXT NOT NULL,actor_id TEXT NOT NULL,
 occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS sprouts_custom_initial BEFORE INSERT ON sprouts_custom_templates
 WHEN NEW.status!='proposed' OR NEW.changed_by!=NEW.author_id OR (NEW.previous_id IS NULL AND NEW.version!=1) OR
 (NEW.previous_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sprouts_custom_templates p WHERE p.id=NEW.previous_id AND p.school_id=NEW.school_id AND p.environment=NEW.environment AND p.owner_id=NEW.owner_id AND p.author_id=NEW.author_id AND p.version+1=NEW.version AND p.status!='proposed'))
 BEGIN SELECT RAISE(ABORT,'invalid custom activity version'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_immutable BEFORE UPDATE OF id,school_id,environment,owner_id,author_member_id,author_id,request_id,previous_id,version,content_json,created_at ON sprouts_custom_templates
 BEGIN SELECT RAISE(ABORT,'immutable custom activity content'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_transition BEFORE UPDATE ON sprouts_custom_templates
 WHEN NEW.changed_by!=OLD.owner_id OR NOT ((OLD.status='proposed' AND NEW.status IN('approved','rejected')) OR (OLD.status='approved' AND NEW.status='archived'))
 BEGIN SELECT RAISE(ABORT,'invalid independent custom activity review'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_create_audit AFTER INSERT ON sprouts_custom_templates
 BEGIN INSERT INTO sprouts_custom_template_audit(id,template_id,school_id,environment,status,actor_id) VALUES(NEW.id||'-proposed',NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_change_audit AFTER UPDATE ON sprouts_custom_templates
 BEGIN INSERT INTO sprouts_custom_template_audit(id,template_id,school_id,environment,status,actor_id) VALUES(NEW.id||'-'||NEW.status,NEW.id,NEW.school_id,NEW.environment,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS sprouts_custom_no_delete BEFORE DELETE ON sprouts_custom_templates
 BEGIN SELECT RAISE(ABORT,'immutable custom activity history'); END;
