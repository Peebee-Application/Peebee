-- Fictional institution rooms and supervised location handovers. No GPS tracking.
CREATE TABLE IF NOT EXISTS sprouts_rooms (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 room_ref TEXT NOT NULL CHECK(room_ref GLOB 'DEMO-*'), kind TEXT NOT NULL CHECK(kind IN ('indoor','outdoor','activity')),
 capacity INTEGER NOT NULL CHECK(capacity>0), status TEXT NOT NULL CHECK(status IN ('active','closed')),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(school_id,environment,room_ref)
);
CREATE TABLE IF NOT EXISTS sprouts_room_positions (
 visit_id TEXT PRIMARY KEY REFERENCES sprouts_care_visits(id),
 school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 current_room_id TEXT REFERENCES sprouts_rooms(id), proposed_room_id TEXT REFERENCES sprouts_rooms(id),
 responsibility_revision INTEGER NOT NULL, proposed_member_id TEXT REFERENCES sprouts_staff_memberships(id),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE IF NOT EXISTS sprouts_room_audit (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 object_kind TEXT NOT NULL CHECK(object_kind IN ('room','visit')),
 object_id TEXT NOT NULL, revision INTEGER NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL,
 room_id TEXT, capacity INTEGER, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sprouts_positions_room ON sprouts_room_positions(school_id,environment,current_room_id);
CREATE TRIGGER IF NOT EXISTS sprouts_room_created AFTER INSERT ON sprouts_rooms
BEGIN
 INSERT INTO sprouts_room_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id,room_id,capacity)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'room',NEW.id,NEW.revision,'created',NEW.changed_by,NEW.id,NEW.capacity);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_room_updated AFTER UPDATE OF revision ON sprouts_rooms
WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO sprouts_room_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id,room_id,capacity)
 VALUES(NEW.id||'-'||NEW.revision,NEW.school_id,NEW.environment,'room',NEW.id,NEW.revision,NEW.status,NEW.changed_by,NEW.id,NEW.capacity);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_room_proposed AFTER INSERT ON sprouts_room_positions
BEGIN
 INSERT INTO sprouts_room_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id,room_id)
 VALUES(NEW.visit_id||'-'||NEW.revision,NEW.school_id,NEW.environment,'visit',NEW.visit_id,NEW.revision,'proposed',NEW.changed_by,NEW.proposed_room_id);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_room_moved AFTER UPDATE OF revision ON sprouts_room_positions
WHEN NEW.revision!=OLD.revision
BEGIN
 INSERT INTO sprouts_room_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id,room_id)
 VALUES(NEW.visit_id||'-'||NEW.revision,NEW.school_id,NEW.environment,'visit',NEW.visit_id,NEW.revision,
 CASE WHEN NEW.proposed_room_id IS NULL THEN 'confirmed' ELSE 'proposed' END,NEW.changed_by,COALESCE(NEW.proposed_room_id,NEW.current_room_id));
END;
