-- Default-off financial lifecycle; do not apply to production without review.
CREATE TABLE IF NOT EXISTS clarion_circle_cycles (
 id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 name TEXT NOT NULL, share_price INTEGER NOT NULL CHECK(share_price > 0),
 max_loan_multiple INTEGER NOT NULL CHECK(max_loan_multiple BETWEEN 1 AND 10),
 reserve_amount INTEGER NOT NULL CHECK(reserve_amount >= 0),
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closing','closed')),
 pool_balance INTEGER NOT NULL DEFAULT 0 CHECK(pool_balance >= 0),
 created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 closed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS circle_cycle_active ON clarion_circle_cycles(circle_id, environment) WHERE status <> 'closed';
CREATE TABLE IF NOT EXISTS clarion_circle_holdings (
 cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), user_id TEXT NOT NULL REFERENCES users(id),
 shares INTEGER NOT NULL DEFAULT 0 CHECK(shares >= 0), paid INTEGER NOT NULL DEFAULT 0 CHECK(paid >= 0),
 PRIMARY KEY(cycle_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_loans (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 user_id TEXT NOT NULL REFERENCES users(id), request_key TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0),
 reason TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('requested','disbursed','repaid','declined')),
 repaid INTEGER NOT NULL DEFAULT 0 CHECK(repaid >= 0 AND repaid <= amount),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), disbursed_at TEXT,
 UNIQUE(cycle_id,user_id,request_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS circle_one_active_loan ON clarion_circle_loans(cycle_id,user_id) WHERE status IN ('requested','disbursed');
CREATE TABLE IF NOT EXISTS clarion_circle_loan_votes (
 loan_id TEXT NOT NULL REFERENCES clarion_circle_loans(id), user_id TEXT NOT NULL REFERENCES users(id),
 decision TEXT NOT NULL CHECK(decision IN ('approve','decline')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), PRIMARY KEY(loan_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_collections (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), user_id TEXT NOT NULL REFERENCES users(id),
 request_key TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('shares','repayment')), loan_id TEXT REFERENCES clarion_circle_loans(id),
 shares INTEGER NOT NULL DEFAULT 0 CHECK(shares >= 0), amount INTEGER NOT NULL CHECK(amount > 0),
 method TEXT NOT NULL CHECK(method IN ('wallet','mobile_money')),
 status TEXT NOT NULL CHECK(status IN ('pending','confirmed','failed','review')),
 provider TEXT, provider_ref TEXT, redirect_url TEXT, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 confirmed_at TEXT, UNIQUE(cycle_id,user_id,request_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS circle_one_pending_external_collection ON clarion_circle_collections(cycle_id,user_id) WHERE method='mobile_money' AND status IN ('pending','review');
CREATE TABLE IF NOT EXISTS clarion_circle_finance_journal (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), user_id TEXT NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK(kind IN ('shares','loan','repayment','shareout')), reference_id TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount <> 0), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(cycle_id,kind,reference_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_close_votes (
 cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), user_id TEXT NOT NULL REFERENCES users(id),
 journal_count INTEGER NOT NULL CHECK(journal_count >= 0),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), PRIMARY KEY(cycle_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_payouts (
 cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), user_id TEXT NOT NULL REFERENCES users(id),
 amount INTEGER NOT NULL CHECK(amount >= 0), paid_at TEXT,
 PRIMARY KEY(cycle_id,user_id)
);

-- Auditable month-end snapshots and discrepancy reports are append-only.
CREATE TABLE IF NOT EXISTS clarion_circle_reconciliation_reports (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 user_id TEXT NOT NULL REFERENCES users(id), period TEXT NOT NULL, pool_balance INTEGER NOT NULL,
 ledger_balance INTEGER NOT NULL, journal_count INTEGER NOT NULL, pending_collections INTEGER NOT NULL,
 open_loans INTEGER NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TABLE IF NOT EXISTS clarion_circle_correction_cases (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 user_id TEXT NOT NULL REFERENCES users(id), reference_id TEXT NOT NULL, note TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 resolved_by TEXT REFERENCES users(id), resolution TEXT, resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS clarion_circle_finance_acceptances (
 cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 accepted_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(cycle_id,user_id)
);
