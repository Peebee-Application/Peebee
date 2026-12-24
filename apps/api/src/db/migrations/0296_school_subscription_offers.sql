-- Sandbox-only institutional subscription planning offers; never a settlement/entitlement.
-- The snapshot remains immutable when Admin changes the policy. A current owner must accept it.
CREATE TABLE IF NOT EXISTS school_subscription_offers (
  id TEXT PRIMARY KEY,
  school_id TEXT NOT NULL REFERENCES edu_schools(id) ON DELETE CASCADE,
  environment TEXT NOT NULL CHECK (environment = 'sandbox'),
  revision INTEGER NOT NULL CHECK (revision > 0),
  policy_revision INTEGER NOT NULL CHECK (policy_revision >= 0),
  stage TEXT NOT NULL CHECK (stage IN ('sprouts','foundations','academy','compass')),
  delivery_model TEXT NOT NULL CHECK (delivery_model IN ('physical','virtual','rotating_hybrid')),
  plan_json TEXT NOT NULL,
  estimate_json TEXT NOT NULL,
  customized INTEGER NOT NULL DEFAULT 0 CHECK(customized IN (0,1)),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed','accepted','withdrawn')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  accepted_by TEXT REFERENCES users(id),
  accepted_at TEXT,
  UNIQUE(school_id,environment,revision),
  CHECK((status = 'accepted' AND accepted_by IS NOT NULL AND accepted_at IS NOT NULL) OR
        (status != 'accepted' AND accepted_by IS NULL AND accepted_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_school_subscription_offers_school ON school_subscription_offers(school_id,environment,revision DESC);
CREATE INDEX IF NOT EXISTS idx_school_subscription_offers_environment ON school_subscription_offers(environment,created_at DESC);
