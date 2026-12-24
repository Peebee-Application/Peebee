-- School-level evidence handoff to/from Classroom Connect; no purchase, invoice,
-- installation order, actual hardware identity or accreditation is created.
CREATE TABLE IF NOT EXISTS school_classroom_commissioning (
 id TEXT PRIMARY KEY,school_id TEXT NOT NULL REFERENCES edu_schools(id),environment TEXT NOT NULL CHECK(environment='sandbox'),owner_id TEXT NOT NULL REFERENCES users(id),
 version INTEGER NOT NULL CHECK(version>=1),revision INTEGER NOT NULL DEFAULT 1 CHECK(revision>=1),profile_revision INTEGER NOT NULL,offer_id TEXT NOT NULL REFERENCES school_subscription_offers(id),
 pathway TEXT NOT NULL CHECK(pathway IN ('existing_equipment','targeted_upgrade','full_transformation')),
 service_ref TEXT CHECK(service_ref IS NULL OR service_ref GLOB 'DEMO-*'),site_ref TEXT NOT NULL CHECK(site_ref GLOB 'DEMO-*'),
 delivery_provider TEXT NOT NULL CHECK(delivery_provider IN ('interactive_only','private_cloudflare','licensed_education_player','private_conference')),
 capture_modes_json TEXT NOT NULL CHECK(json_valid(capture_modes_json) AND json_array_length(capture_modes_json) BETWEEN 1 AND 3),
 checks_json TEXT NOT NULL CHECK(json_valid(checks_json)),status TEXT NOT NULL CHECK(status IN ('proposed','approved','rejected','revoked')),
 proposed_at TEXT NOT NULL DEFAULT(datetime('now')),changed_by TEXT NOT NULL,changed_at TEXT NOT NULL DEFAULT(datetime('now')),reviewed_by TEXT,reviewed_at TEXT,expires_at TEXT,
 UNIQUE(school_id,environment,owner_id,version),CHECK(pathway='existing_equipment' OR service_ref IS NOT NULL),
 CHECK((status='proposed' AND reviewed_by IS NULL AND reviewed_at IS NULL AND expires_at IS NULL) OR (status='rejected' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND expires_at IS NULL) OR (status IN ('approved','revoked') AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND expires_at IS NOT NULL)),CHECK(reviewed_by IS NULL OR reviewed_by!=owner_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_classroom_pending_commissioning ON school_classroom_commissioning(school_id,environment,owner_id) WHERE status='proposed';
CREATE TABLE IF NOT EXISTS school_classroom_commissioning_audit(id TEXT PRIMARY KEY,commissioning_id TEXT NOT NULL,school_id TEXT NOT NULL,environment TEXT NOT NULL CHECK(environment='sandbox'),revision INTEGER NOT NULL,status TEXT NOT NULL,actor_id TEXT NOT NULL,occurred_at TEXT NOT NULL DEFAULT(datetime('now')));
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_created AFTER INSERT ON school_classroom_commissioning BEGIN INSERT INTO school_classroom_commissioning_audit(id,commissioning_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-1',NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_scope BEFORE UPDATE OF school_id,environment,owner_id,version,profile_revision,offer_id,pathway,service_ref,site_ref,delivery_provider,capture_modes_json,checks_json,proposed_at ON school_classroom_commissioning BEGIN SELECT RAISE(ABORT,'immutable school commissioning proposal'); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_transition BEFORE UPDATE ON school_classroom_commissioning WHEN NEW.revision!=OLD.revision+1 OR NOT ((OLD.status='proposed' AND NEW.status IN ('approved','rejected')) OR (OLD.status='approved' AND NEW.status='revoked' AND NEW.reviewed_by=OLD.reviewed_by AND NEW.reviewed_at=OLD.reviewed_at AND NEW.expires_at=OLD.expires_at)) BEGIN SELECT RAISE(ABORT,'invalid school commissioning decision'); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_changed AFTER UPDATE OF status ON school_classroom_commissioning BEGIN INSERT INTO school_classroom_commissioning_audit(id,commissioning_id,school_id,environment,revision,status,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.school_id,NEW.environment,NEW.revision,NEW.status,NEW.changed_by); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_no_delete BEFORE DELETE ON school_classroom_commissioning BEGIN SELECT RAISE(ABORT,'immutable school commissioning history'); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_audit_no_update BEFORE UPDATE ON school_classroom_commissioning_audit BEGIN SELECT RAISE(ABORT,'immutable school commissioning audit'); END;
CREATE TRIGGER IF NOT EXISTS classroom_commissioning_audit_no_delete BEFORE DELETE ON school_classroom_commissioning_audit BEGIN SELECT RAISE(ABORT,'immutable school commissioning audit'); END;
ALTER TABLE school_private_classrooms ADD COLUMN commissioning_id TEXT REFERENCES school_classroom_commissioning(id);
CREATE TRIGGER IF NOT EXISTS school_private_room_commissioning_scope BEFORE UPDATE OF commissioning_id ON school_private_classrooms BEGIN SELECT RAISE(ABORT,'immutable school classroom commissioning binding'); END;
