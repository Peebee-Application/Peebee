-- Additive project delivery records, separate from legacy fundraising causes.
-- The API requires both the admin sandbox switch and migrated tables.
CREATE TABLE IF NOT EXISTS clarion_projects (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), group_id TEXT REFERENCES clarion_groups(id),
  title TEXT NOT NULL, objective TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL CHECK(template IN ('general','construction','events','community','education','agriculture','business')),
  audience TEXT NOT NULL CHECK(audience IN ('private','members','public')),
  finance_mode TEXT NOT NULL CHECK(finance_mode IN ('none','self','external','pooled')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused','blocked','completed','cancelled')),
  target_date TEXT, public_summary TEXT NOT NULL DEFAULT '', community_monitor INTEGER NOT NULL DEFAULT 0 CHECK(community_monitor IN (0,1)),
  environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')),
  closeout_note TEXT, asset_owner TEXT, maintenance_note TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cproj_environment ON clarion_projects(environment,audience,status,created_at);
CREATE TABLE IF NOT EXISTS clarion_project_members (
  project_id TEXT NOT NULL REFERENCES clarion_projects(id), user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK(role IN ('manager','member','approver','treasurer','inspector')), status TEXT NOT NULL CHECK(status IN ('invited','active','revoked')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(project_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_cproj_members_user ON clarion_project_members(user_id,status);
CREATE TABLE IF NOT EXISTS clarion_project_milestones (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), title TEXT NOT NULL, workstream TEXT NOT NULL DEFAULT '',
  due_date TEXT, depends_on TEXT REFERENCES clarion_project_milestones(id),
  status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','doing','blocked','done')), evidence TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cproj_miles ON clarion_project_milestones(project_id);
CREATE TABLE IF NOT EXISTS clarion_project_updates (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), author_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('progress','observation','response')), audience TEXT NOT NULL CHECK(audience IN ('members','public')),
  body TEXT NOT NULL, observed_on TEXT, location_label TEXT, review TEXT NOT NULL DEFAULT 'published' CHECK(review IN ('pending','published','hidden')),
  reply_to TEXT REFERENCES clarion_project_updates(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cproj_updates ON clarion_project_updates(project_id,created_at);
CREATE TABLE IF NOT EXISTS clarion_project_resources (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), title TEXT NOT NULL, unit TEXT NOT NULL,
  target INTEGER NOT NULL CHECK(target>0), audience TEXT NOT NULL CHECK(audience IN ('members','public')),
  committed INTEGER NOT NULL DEFAULT 0 CHECK(committed>=0), delivered INTEGER NOT NULL DEFAULT 0 CHECK(delivered>=0),
  CHECK(committed+delivered<=target)
);
CREATE TABLE IF NOT EXISTS clarion_project_resource_offers (
  id TEXT PRIMARY KEY, resource_id TEXT NOT NULL REFERENCES clarion_project_resources(id),
  user_id TEXT NOT NULL REFERENCES users(id), quantity INTEGER NOT NULL CHECK(quantity>0),
  delivered INTEGER NOT NULL DEFAULT 0 CHECK(delivered>=0 AND delivered<=quantity),
  status TEXT NOT NULL CHECK(status IN ('pledged','delivered','cancelled')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cproj_offer_active ON clarion_project_resource_offers(resource_id,user_id) WHERE status='pledged';
CREATE TABLE IF NOT EXISTS clarion_project_expenses (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), requester_id TEXT NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL, category TEXT NOT NULL, supplier TEXT NOT NULL, amount_ugx INTEGER NOT NULL CHECK(amount_ugx>0),
  receipt_reference TEXT, milestone_id TEXT REFERENCES clarion_project_milestones(id),
  review TEXT NOT NULL DEFAULT 'reported' CHECK(review IN ('reported','evidence_recorded','independently_confirmed','disputed','resolved')),
  delivery TEXT NOT NULL DEFAULT 'not_verified' CHECK(delivery IN ('not_verified','confirmed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cproj_expenses ON clarion_project_expenses(project_id);
CREATE TABLE IF NOT EXISTS clarion_project_links (
  project_id TEXT NOT NULL REFERENCES clarion_projects(id), kind TEXT NOT NULL CHECK(kind IN ('campaign','group','celebration','circle')),
  target_id TEXT NOT NULL, audience TEXT NOT NULL CHECK(audience IN ('members','public')),
  PRIMARY KEY(project_id,kind,target_id)
);
CREATE TABLE IF NOT EXISTS clarion_project_audit (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), actor_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL, target_id TEXT, details TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
