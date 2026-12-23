-- Guest-only non-money resource coordination. No account, phone, or payment records.
CREATE TABLE clarion_project_guest_options (
 resource_id TEXT PRIMARY KEY REFERENCES clarion_project_resources(id),
 accepted TEXT NOT NULL, general_area TEXT NOT NULL, window_label TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1))
);
CREATE TABLE clarion_project_guest_pledges (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, resource_id TEXT NOT NULL REFERENCES clarion_project_resources(id),
 project_title TEXT NOT NULL, resource_title TEXT NOT NULL, unit TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity>0), received INTEGER NOT NULL DEFAULT 0 CHECK(received>=0 AND received<=quantity),
 status TEXT NOT NULL CHECK(status IN ('pending','confirmed','delivered','cancelled')),
 instructions TEXT, review_note TEXT, resolution TEXT,
 review_state TEXT NOT NULL DEFAULT 'none' CHECK(review_state IN ('none','pending','resolved')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(status='delivered' OR received=0)
);
CREATE INDEX idx_guest_pledge_resource ON clarion_project_guest_pledges(resource_id,status);
CREATE TABLE clarion_project_guest_events (
 id TEXT PRIMARY KEY, pledge_id TEXT NOT NULL REFERENCES clarion_project_guest_pledges(id),
 action TEXT NOT NULL, actor_id TEXT REFERENCES users(id), note TEXT, old_received INTEGER, new_received INTEGER,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- Capacity and project/resource visibility checked atomically with INSERT.
CREATE TRIGGER guest_pledge_reserve BEFORE INSERT ON clarion_project_guest_pledges BEGIN
 SELECT CASE WHEN NOT EXISTS(
 SELECT 1 FROM clarion_project_resources r JOIN clarion_projects p ON p.id=r.project_id
 JOIN clarion_project_guest_options g ON g.resource_id=r.id
 WHERE r.id=NEW.resource_id AND r.audience='public' AND p.audience='public'
 AND p.environment='live' AND p.finance_mode='none' AND p.status='active' AND g.enabled=1
 AND r.committed+r.delivered+NEW.quantity<=r.target
 ) OR NEW.status!='pending' THEN RAISE(ABORT,'Guest reservation unavailable') END;
 UPDATE clarion_project_resources SET committed=committed+NEW.quantity WHERE id=NEW.resource_id;
END;
CREATE TRIGGER guest_pledge_scope_immutable BEFORE UPDATE OF id,token_hash,resource_id,quantity,project_title,resource_title,unit ON clarion_project_guest_pledges BEGIN
 SELECT RAISE(ABORT,'Guest pledge scope immutable');
END;
CREATE TRIGGER guest_pledge_balance BEFORE UPDATE OF status,received ON clarion_project_guest_pledges BEGIN
 SELECT CASE WHEN NOT (
 (OLD.status='pending' AND NEW.status IN ('confirmed','cancelled')) OR
 (OLD.status='confirmed' AND NEW.status IN ('delivered','cancelled')) OR
 (OLD.status='delivered' AND NEW.status='delivered' AND OLD.review_state='pending' AND NEW.review_state='resolved')
 ) THEN RAISE(ABORT,'Invalid guest pledge transition') END;
 UPDATE clarion_project_resources SET
 committed=committed-(CASE WHEN OLD.status IN ('pending','confirmed') AND NEW.status IN ('delivered','cancelled') THEN OLD.quantity ELSE 0 END),
 delivered=delivered+NEW.received-OLD.received
 WHERE id=OLD.resource_id;
END;
CREATE TRIGGER guest_pledge_no_delete BEFORE DELETE ON clarion_project_guest_pledges BEGIN SELECT RAISE(ABORT,'Guest pledge history is retained'); END;
CREATE TRIGGER guest_pledge_events_no_update BEFORE UPDATE ON clarion_project_guest_events BEGIN SELECT RAISE(ABORT,'Guest pledge audit immutable'); END;
CREATE TRIGGER guest_pledge_events_no_delete BEFORE DELETE ON clarion_project_guest_events BEGIN SELECT RAISE(ABORT,'Guest pledge audit immutable'); END;
