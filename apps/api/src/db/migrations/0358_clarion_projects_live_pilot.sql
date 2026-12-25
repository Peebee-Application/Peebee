-- Additive marker for real invite-only, nonfinancial pilot projects. No activation here.
ALTER TABLE clarion_projects ADD COLUMN live_pilot INTEGER NOT NULL DEFAULT 0 CHECK(live_pilot IN (0,1));
CREATE INDEX idx_cproj_live_pilot ON clarion_projects(environment,live_pilot,created_at);
CREATE TRIGGER cproj_live_pilot_create_guard BEFORE INSERT ON clarion_projects
WHEN NEW.live_pilot=1 AND (NEW.environment!='live' OR NEW.audience!='private' OR NEW.finance_mode!='none' OR NEW.group_id IS NOT NULL OR NEW.community_monitor!=0 OR NEW.public_summary!='')
BEGIN SELECT RAISE(ABORT,'Pilot projects must be private and nonfinancial'); END;
CREATE TRIGGER cproj_live_pilot_update_guard BEFORE UPDATE OF environment,live_pilot,audience,finance_mode,group_id,community_monitor,public_summary ON clarion_projects
WHEN NEW.live_pilot!=OLD.live_pilot OR (OLD.live_pilot=1 AND (NEW.environment!='live' OR NEW.audience!='private' OR NEW.finance_mode!='none' OR NEW.group_id IS NOT NULL OR NEW.community_monitor!=0 OR NEW.public_summary!=''))
BEGIN SELECT RAISE(ABORT,'Cannot convert or expose a private pilot record'); END;
