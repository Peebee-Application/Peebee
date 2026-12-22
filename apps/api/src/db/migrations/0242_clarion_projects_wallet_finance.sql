-- Pooled project finance: existing Peebee sandbox wallet only.
-- Project funds are not a second user wallet and do not touch cause or Circle balances.
CREATE TABLE IF NOT EXISTS clarion_project_finance_rules (
 project_id TEXT PRIMARY KEY REFERENCES clarion_projects(id), id TEXT NOT NULL UNIQUE, configured_by TEXT NOT NULL REFERENCES users(id),
 terms TEXT NOT NULL, threshold_ugx INTEGER NOT NULL CHECK(threshold_ugx>0), disposition TEXT NOT NULL CHECK(disposition='proportional_return'),
 status TEXT NOT NULL CHECK(status IN ('proposed','open','closing','closed')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS clarion_project_finance_acceptance (
 rule_id TEXT NOT NULL REFERENCES clarion_project_finance_rules(id), user_id TEXT NOT NULL REFERENCES users(id), accepted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(rule_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_project_budget_categories (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), label TEXT NOT NULL, cap INTEGER NOT NULL CHECK(cap>0),
 committed INTEGER NOT NULL DEFAULT 0 CHECK(committed>=0), spent INTEGER NOT NULL DEFAULT 0 CHECK(spent>=0), CHECK(committed+spent<=cap),
 UNIQUE(project_id,label)
);
CREATE TABLE IF NOT EXISTS clarion_project_funding_buckets (
 project_id TEXT NOT NULL REFERENCES clarion_projects(id), restriction TEXT NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0 CHECK(confirmed>=0),
 available INTEGER NOT NULL DEFAULT 0 CHECK(available>=0), committed INTEGER NOT NULL DEFAULT 0 CHECK(committed>=0),
 spent INTEGER NOT NULL DEFAULT 0 CHECK(spent>=0), refunded INTEGER NOT NULL DEFAULT 0 CHECK(refunded>=0),
 CHECK(confirmed=available+committed+spent+refunded), PRIMARY KEY(project_id,restriction)
);
CREATE TABLE IF NOT EXISTS clarion_project_pledges (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), user_id TEXT NOT NULL REFERENCES users(id), restriction TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0), request_key TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pledged','cancelled','fulfilled')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(project_id,user_id,request_key)
);
CREATE TABLE IF NOT EXISTS clarion_project_contributions (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), user_id TEXT NOT NULL REFERENCES users(id), restriction TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0), request_key TEXT NOT NULL, method TEXT NOT NULL CHECK(method IN ('sandbox_wallet','sandbox_mobile_money')),
 pledge_id TEXT REFERENCES clarion_project_pledges(id), rule_id TEXT NOT NULL REFERENCES clarion_project_finance_rules(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(project_id,user_id,request_key), UNIQUE(pledge_id)
);
CREATE TABLE IF NOT EXISTS clarion_project_spending_requests (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), requester TEXT NOT NULL REFERENCES users(id), payee TEXT NOT NULL REFERENCES users(id),
 purpose TEXT NOT NULL, request_key TEXT NOT NULL, category_id TEXT NOT NULL REFERENCES clarion_project_budget_categories(id), restriction TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount>0), request_type TEXT NOT NULL CHECK(request_type IN ('supplier','reimbursement')), disclosure TEXT NOT NULL,
 required_approvals INTEGER NOT NULL CHECK(required_approvals IN (1,2)), rule_id TEXT NOT NULL REFERENCES clarion_project_finance_rules(id),
 milestone_id TEXT REFERENCES clarion_project_milestones(id),
 status TEXT NOT NULL CHECK(status IN ('requested','approved','declined','cancelled','paid')), disputed INTEGER NOT NULL DEFAULT 0 CHECK(disputed IN (0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(project_id,requester,request_key)
);
CREATE TABLE IF NOT EXISTS clarion_project_spending_votes (
 request_id TEXT NOT NULL REFERENCES clarion_project_spending_requests(id), approver TEXT NOT NULL REFERENCES users(id),
 decision TEXT NOT NULL CHECK(decision IN ('approve','decline')), reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(request_id,approver)
);
CREATE TABLE IF NOT EXISTS clarion_project_close_votes (
 project_id TEXT NOT NULL REFERENCES clarion_projects(id), approver TEXT NOT NULL REFERENCES users(id), journal_count INTEGER NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('completed','cancelled')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(project_id,approver)
);
CREATE TABLE IF NOT EXISTS clarion_project_refunds (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), contribution_id TEXT NOT NULL UNIQUE REFERENCES clarion_project_contributions(id),
 recipient TEXT NOT NULL REFERENCES users(id), restriction TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
 status TEXT NOT NULL CHECK(status IN ('pending','settled')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS clarion_project_finance_journal (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES clarion_projects(id), actor_id TEXT NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL, reference TEXT NOT NULL, restriction TEXT NOT NULL, amount INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(project_id,kind,reference)
);
