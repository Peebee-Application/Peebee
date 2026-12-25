-- Fictional school-to-home transport rehearsal; never actual vehicle dispatch or child release.
CREATE TABLE IF NOT EXISTS sprouts_home_routes (
 id TEXT PRIMARY KEY, school_id TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='sandbox'),
 owner_id TEXT NOT NULL, vehicle_ref TEXT NOT NULL CHECK(vehicle_ref GLOB 'DEMO-*'), care_day TEXT NOT NULL,
 driver_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 attendant_member_id TEXT NOT NULL REFERENCES sprouts_staff_memberships(id),
 capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 40),
 roster_json TEXT NOT NULL CHECK(json_valid(roster_json) AND json_array_length(roster_json) BETWEEN 1 AND capacity),
 driver_accepted INTEGER NOT NULL DEFAULT 0 CHECK(driver_accepted IN(0,1)),
 attendant_accepted INTEGER NOT NULL DEFAULT 0 CHECK(attendant_accepted IN(0,1)),
 status TEXT NOT NULL CHECK(status IN('planned','moving','stopped','campus_pending','campus','completed','cancelled')),
 stop_child_id TEXT, recovery_member_id TEXT REFERENCES sprouts_staff_memberships(id),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 CHECK(driver_member_id!=attendant_member_id),
 CHECK((status='stopped')=(stop_child_id IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS sprouts_home_children (
 id TEXT PRIMARY KEY, route_id TEXT NOT NULL REFERENCES sprouts_home_routes(id), school_id TEXT NOT NULL,
 environment TEXT NOT NULL CHECK(environment='sandbox'), visit_id TEXT NOT NULL REFERENCES sprouts_care_visits(id),
 responsibility_revision INTEGER NOT NULL, stop_ref TEXT NOT NULL CHECK(stop_ref GLOB 'DEMO-*'),
 state TEXT NOT NULL CHECK(state IN('expected','boarded','released','returned','cancelled')),
 guardian_link_id TEXT REFERENCES sprouts_guardians(id), consent TEXT NOT NULL DEFAULT 'pending' CHECK(consent IN('pending','consented','revoked')),
 revision INTEGER NOT NULL DEFAULT 1, changed_by TEXT NOT NULL, changed_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(route_id,visit_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sprouts_home_active_visit ON sprouts_home_children(visit_id) WHERE state IN('expected','boarded');
CREATE TABLE IF NOT EXISTS sprouts_home_audit (
 id TEXT PRIMARY KEY, route_id TEXT NOT NULL, child_id TEXT, revision INTEGER NOT NULL,
 action TEXT NOT NULL, actor_id TEXT NOT NULL, occurred_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_created AFTER INSERT ON sprouts_home_routes BEGIN
 INSERT INTO sprouts_home_children(id,route_id,school_id,environment,visit_id,responsibility_revision,stop_ref,state,changed_by)
 SELECT json_extract(j.value,'$.childId'),NEW.id,NEW.school_id,NEW.environment,json_extract(j.value,'$.visitId'),json_extract(j.value,'$.responsibilityRevision'),json_extract(j.value,'$.stopRef'),'expected',NEW.changed_by FROM json_each(NEW.roster_json) j;
 INSERT INTO sprouts_home_audit(id,route_id,revision,action,actor_id) VALUES(NEW.id||'-1',NEW.id,1,'planned',NEW.changed_by);
END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_scope BEFORE UPDATE OF school_id,environment,owner_id,vehicle_ref,care_day,driver_member_id,attendant_member_id,capacity,roster_json ON sprouts_home_routes BEGIN SELECT RAISE(ABORT,'immutable home route'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_child_scope BEFORE UPDATE OF route_id,school_id,environment,visit_id,responsibility_revision,stop_ref ON sprouts_home_children BEGIN SELECT RAISE(ABORT,'immutable home child'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_transition BEFORE UPDATE ON sprouts_home_routes WHEN NEW.revision!=OLD.revision+1 OR NEW.driver_accepted<OLD.driver_accepted OR NEW.attendant_accepted<OLD.attendant_accepted OR NOT (
 (OLD.status='planned' AND NEW.status IN('planned','moving','cancelled','campus_pending')) OR
 (OLD.status='moving' AND NEW.status IN('stopped','campus_pending')) OR
 (OLD.status='stopped' AND NEW.status IN('moving','campus_pending')) OR
 (OLD.status='campus_pending' AND NEW.status IN('campus_pending','campus')) OR
 (OLD.status='campus' AND NEW.status IN('completed','campus_pending'))
) BEGIN SELECT RAISE(ABORT,'invalid home route transition'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_reconcile BEFORE UPDATE OF status ON sprouts_home_routes WHEN NEW.status!=OLD.status AND (
 (SELECT COUNT(*) FROM sprouts_home_children c WHERE c.route_id=OLD.id)!=json_array_length(OLD.roster_json) OR
 (OLD.status='planned' AND NEW.status='moving' AND (NEW.driver_accepted!=1 OR NEW.attendant_accepted!=1 OR EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=OLD.id AND (c.state!='boarded' OR c.consent!='consented')))) OR
 (NEW.status='stopped' AND NOT EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=OLD.id AND c.id=NEW.stop_child_id AND c.state='boarded')) OR
 (NEW.status='campus' AND NEW.recovery_member_id IS NULL) OR
 (NEW.status='completed' AND EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=OLD.id AND c.state NOT IN('released','returned','cancelled'))) OR
 (NEW.status='cancelled' AND EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=OLD.id AND c.state!='expected'))
) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_child_transition BEFORE UPDATE ON sprouts_home_children WHEN NEW.revision!=OLD.revision+1 OR NOT (
 (OLD.state='expected' AND NEW.state IN('expected','boarded','cancelled')) OR
 (OLD.state='boarded' AND NEW.state IN('boarded','expected','released','returned'))
) OR (OLD.consent='revoked' AND NEW.consent!='revoked') OR (OLD.guardian_link_id IS NOT NULL AND NEW.guardian_link_id IS NOT OLD.guardian_link_id)
BEGIN SELECT RAISE(ABORT,'invalid home child transition'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_audit AFTER UPDATE OF revision ON sprouts_home_routes BEGIN
 INSERT INTO sprouts_home_audit(id,route_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.id,NEW.revision,CASE WHEN NEW.status!=OLD.status THEN NEW.status WHEN NEW.driver_accepted>OLD.driver_accepted THEN 'driver_accepted' WHEN NEW.attendant_accepted>OLD.attendant_accepted THEN 'attendant_accepted' ELSE 'recovery_reassigned' END,NEW.changed_by);
 UPDATE sprouts_home_children SET state='cancelled',revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now') WHERE route_id=NEW.id AND (NEW.status='cancelled' OR (OLD.status='planned' AND NEW.status='campus_pending')) AND state='expected';
END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_return_gate BEFORE UPDATE OF state ON sprouts_home_children
WHEN OLD.state='boarded' AND NEW.state='returned' AND NOT EXISTS(
 SELECT 1 FROM sprouts_home_routes t JOIN sprouts_staff_memberships m ON m.id=t.recovery_member_id
 JOIN users u ON u.id=m.staff_id JOIN sprouts_responsibility r ON r.visit_id=OLD.visit_id AND r.school_id=OLD.school_id AND r.environment=OLD.environment
 JOIN sprouts_care_visits v ON v.id=r.visit_id AND v.school_id=r.school_id AND v.environment=r.environment
 WHERE t.id=OLD.route_id AND t.status='campus' AND m.school_id=t.school_id AND m.environment=t.environment
 AND m.status='verified' AND m.staff_id=NEW.changed_by AND u.status='active' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL)
 AND v.state IN('in_care','held'))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_return_responsibility AFTER UPDATE OF state ON sprouts_home_children
WHEN OLD.state='boarded' AND NEW.state='returned' BEGIN
 UPDATE sprouts_responsibility SET current_member_id=(SELECT recovery_member_id FROM sprouts_home_routes WHERE id=NEW.route_id),proposed_member_id=NULL,revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now')
 WHERE visit_id=NEW.visit_id AND school_id=NEW.school_id AND environment=NEW.environment;
 -- Last pre-trip room is no longer a verified physical location. Staff must separately confirm the next room.
 UPDATE sprouts_room_positions SET current_room_id=NULL,proposed_room_id=NULL,proposed_member_id=NULL,responsibility_revision=(SELECT revision FROM sprouts_responsibility WHERE visit_id=NEW.visit_id),revision=revision+1,changed_by=NEW.changed_by,changed_at=datetime('now')
 WHERE visit_id=NEW.visit_id AND school_id=NEW.school_id AND environment=NEW.environment;
END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_child_audit AFTER UPDATE OF revision ON sprouts_home_children BEGIN
 INSERT INTO sprouts_home_audit(id,route_id,child_id,revision,action,actor_id) VALUES(NEW.id||'-'||NEW.revision,NEW.route_id,NEW.id,NEW.revision,CASE WHEN NEW.state!=OLD.state THEN NEW.state ELSE NEW.consent END,NEW.changed_by);
END;
-- Block ordinary school pickup while the learner is reserved on a home route. The
-- assigned attendant at a confirmed stop uses the existing atomic care release and pass.
CREATE TRIGGER IF NOT EXISTS sprouts_home_release_gate BEFORE UPDATE OF state ON sprouts_care_visits
WHEN NEW.state='released' AND OLD.state!='released' AND EXISTS(
 SELECT 1 FROM sprouts_home_children c JOIN sprouts_home_routes t ON t.id=c.route_id
 WHERE c.visit_id=OLD.id AND c.school_id=OLD.school_id AND c.environment=OLD.environment AND c.state IN('expected','boarded')
 AND NOT (c.state='boarded' AND t.status='stopped' AND t.stop_child_id=c.id AND c.consent='consented'
 AND EXISTS(SELECT 1 FROM sprouts_staff_memberships n JOIN users u ON u.id=n.staff_id
 JOIN sprouts_responsibility r ON r.visit_id=c.visit_id AND r.school_id=c.school_id AND r.environment=c.environment
 WHERE n.id=t.attendant_member_id AND n.staff_id=NEW.released_by AND n.status='verified' AND n.school_id=t.school_id AND n.environment=t.environment
 AND u.status='active' AND (u.phone_verified_at IS NOT NULL OR u.email_verified_at IS NOT NULL)
 AND r.current_member_id=n.id AND r.revision=c.responsibility_revision))
) BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_release_record AFTER UPDATE OF state ON sprouts_care_visits WHEN NEW.state='released' AND OLD.state='in_care' BEGIN
 UPDATE sprouts_home_children SET state='released',revision=revision+1,changed_by=NEW.released_by,changed_at=datetime('now')
 WHERE visit_id=NEW.id AND school_id=NEW.school_id AND environment=NEW.environment AND state='boarded'
 AND EXISTS(SELECT 1 FROM sprouts_home_routes t WHERE t.id=route_id AND t.status='stopped' AND t.stop_child_id=sprouts_home_children.id);
END;
-- Preserve accountability while on the bus. A custody hold may still be opened.
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_outing BEFORE INSERT ON sprouts_outing_rehearsals
WHEN EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.visit_id=NEW.visit_id AND c.school_id=NEW.school_id AND c.environment=NEW.environment AND c.state IN('expected','boarded'))
BEGIN SELECT RAISE(ABORT,'home route already reserved'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_room BEFORE UPDATE ON sprouts_room_positions
WHEN EXISTS(SELECT 1 FROM sprouts_home_children c JOIN sprouts_home_routes t ON t.id=c.route_id WHERE c.visit_id=OLD.visit_id AND c.state='boarded' AND t.status!='completed')
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_transfer BEFORE UPDATE ON sprouts_responsibility
WHEN EXISTS(SELECT 1 FROM sprouts_home_children c JOIN sprouts_home_routes t ON t.id=c.route_id WHERE c.visit_id=OLD.visit_id AND c.state='boarded' AND t.status!='completed')
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_drill_block BEFORE UPDATE OF status ON sprouts_roll_call_drills
WHEN NEW.status='completed' AND EXISTS(SELECT 1 FROM sprouts_roll_call_roster q JOIN sprouts_home_children c ON c.visit_id=q.visit_id WHERE q.drill_id=OLD.id AND c.state='boarded')
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_route_no_delete BEFORE DELETE ON sprouts_home_routes BEGIN SELECT RAISE(ABORT,'immutable home route'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_child_no_delete BEFORE DELETE ON sprouts_home_children BEGIN SELECT RAISE(ABORT,'immutable home child'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_audit_no_update BEFORE UPDATE ON sprouts_home_audit BEGIN SELECT RAISE(ABORT,'immutable home audit'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_audit_no_delete BEFORE DELETE ON sprouts_home_audit BEGIN SELECT RAISE(ABORT,'immutable home audit'); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_crew_new_visit BEFORE INSERT ON sprouts_responsibility
WHEN EXISTS(SELECT 1 FROM sprouts_home_routes t WHERE t.school_id=NEW.school_id AND t.environment=NEW.environment
 AND t.status IN('moving','stopped','campus_pending') AND (NEW.current_member_id IN(t.driver_member_id,t.attendant_member_id) OR NEW.proposed_member_id IN(t.driver_member_id,t.attendant_member_id)))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER IF NOT EXISTS sprouts_home_no_crew_reassignment BEFORE UPDATE ON sprouts_responsibility
WHEN EXISTS(SELECT 1 FROM sprouts_home_routes t WHERE t.school_id=NEW.school_id AND t.environment=NEW.environment
 AND t.status IN('moving','stopped','campus_pending') AND (NEW.current_member_id IN(t.driver_member_id,t.attendant_member_id) OR NEW.proposed_member_id IN(t.driver_member_id,t.attendant_member_id))
 AND NOT EXISTS(SELECT 1 FROM sprouts_home_children c WHERE c.route_id=t.id AND c.visit_id=NEW.visit_id AND c.state='boarded'))
BEGIN SELECT RAISE(IGNORE); END;
-- Preserve the existing room audit, but an intentionally unconfirmed post-route
-- location must not be represented as a confirmed physical room.
DROP TRIGGER IF EXISTS sprouts_room_moved;
CREATE TRIGGER IF NOT EXISTS sprouts_room_moved AFTER UPDATE OF revision ON sprouts_room_positions
WHEN NEW.revision!=OLD.revision BEGIN
 INSERT INTO sprouts_room_audit(id,school_id,environment,object_kind,object_id,revision,action,actor_id,room_id)
 VALUES(NEW.visit_id||'-'||NEW.revision,NEW.school_id,NEW.environment,'visit',NEW.visit_id,NEW.revision,
 CASE WHEN NEW.proposed_room_id IS NOT NULL THEN 'proposed' WHEN NEW.current_room_id IS NULL THEN 'unconfirmed' ELSE 'confirmed' END,
 NEW.changed_by,COALESCE(NEW.proposed_room_id,NEW.current_room_id));
END;
