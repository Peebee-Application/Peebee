-- Planning and externally reported operating results, separate from the closed
-- project ledger. Neither a plan nor an observation is investment authority,
-- title, payout instruction, or new primary-wallet balance.
CREATE TABLE IF NOT EXISTS clarion_project_asset_plans (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id),
 version INTEGER NOT NULL CHECK(version>0), author_id TEXT NOT NULL REFERENCES users(id),
 asset_label TEXT NOT NULL, source_kind TEXT NOT NULL CHECK(source_kind IN ('own_external','external_sponsor','group_proposed','circle_proposed')),
 source_note TEXT NOT NULL, proposed_cap_ugx INTEGER NOT NULL CHECK(proposed_cap_ugx>=0),
 ownership TEXT NOT NULL, maintenance TEXT NOT NULL, risk_note TEXT NOT NULL,
 liquidity_note TEXT NOT NULL, returns_note TEXT NOT NULL, loss_exit_note TEXT NOT NULL,
 change_reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')),
 UNIQUE(project_id,version)
);
CREATE TABLE IF NOT EXISTS clarion_project_asset_reports (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id),
 plan_id TEXT NOT NULL REFERENCES clarion_project_asset_plans(id), author_id TEXT NOT NULL REFERENCES users(id),
 period_start TEXT NOT NULL, period_end TEXT NOT NULL,
 reported_income INTEGER NOT NULL CHECK(reported_income>=0), reported_cost INTEGER NOT NULL CHECK(reported_cost>=0),
 evidence_note TEXT NOT NULL, previous_report_id TEXT REFERENCES clarion_project_asset_reports(id),
 created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS clarion_project_asset_first_period ON clarion_project_asset_reports(project_id,period_start,period_end) WHERE previous_report_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS clarion_project_asset_revision ON clarion_project_asset_reports(previous_report_id) WHERE previous_report_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS clarion_project_asset_report_reviews (
 id TEXT PRIMARY KEY, report_id TEXT NOT NULL REFERENCES clarion_project_asset_reports(id),
 reviewer_id TEXT NOT NULL REFERENCES users(id), disposition TEXT NOT NULL CHECK(disposition IN ('evidence_reviewed','disputed')),
 reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(report_id,reviewer_id)
);
