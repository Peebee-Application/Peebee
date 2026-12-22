-- Mock provider collections through the existing payment router. Pending collections cannot become available funds.
ALTER TABLE clarion_project_finance_rules ADD COLUMN allow_mock_provider INTEGER NOT NULL DEFAULT 0 CHECK(allow_mock_provider IN (0,1));
CREATE TABLE IF NOT EXISTS clarion_project_provider_collections (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), user_id TEXT NOT NULL REFERENCES users(id), rule_id TEXT NOT NULL REFERENCES clarion_project_finance_rules(id),
 request_key TEXT NOT NULL, restriction TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), pledge_id TEXT REFERENCES clarion_project_pledges(id),
 provider TEXT NOT NULL CHECK(provider IN ('mtn_mock','airtel_mock','flutterwave_mock','yo_mock')), provider_ref TEXT,
 status TEXT NOT NULL CHECK(status IN ('pending','review','settled','failed')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(project_id,user_id,request_key), UNIQUE(provider,provider_ref)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cproj_pending_provider_user ON clarion_project_provider_collections(project_id,user_id) WHERE status IN ('pending','review');
CREATE UNIQUE INDEX IF NOT EXISTS idx_cproj_pending_provider_pledge ON clarion_project_provider_collections(pledge_id) WHERE status IN ('pending','review');
CREATE TABLE IF NOT EXISTS clarion_project_provider_checks (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), collection_id TEXT NOT NULL REFERENCES clarion_project_provider_collections(id),
 checked_by TEXT NOT NULL REFERENCES users(id), provider TEXT NOT NULL, lookup_reference TEXT NOT NULL, expected_amount INTEGER NOT NULL,
 currency TEXT NOT NULL CHECK(currency='UGX'), outcome TEXT NOT NULL CHECK(outcome IN ('pending','successful','failed','unknown','unavailable')),
 evidence_kind TEXT NOT NULL CHECK(evidence_kind='sandbox_mock'), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
