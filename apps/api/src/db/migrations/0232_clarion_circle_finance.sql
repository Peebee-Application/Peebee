-- Default-off financial lifecycle; do not apply to production without review.
CREATE TABLE IF NOT EXISTS clarion_circle_cycles (
 id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 name TEXT NOT NULL, share_price INTEGER NOT NULL CHECK(share_price > 0),
 max_loan_multiple INTEGER NOT NULL CHECK(max_loan_multiple BETWEEN 1 AND 10),
 reserve_amount INTEGER NOT NULL CHECK(reserve_amount >= 0),
 interest_bps INTEGER NOT NULL DEFAULT 0 CHECK(interest_bps BETWEEN 0 AND 10000),
 loan_term_days INTEGER NOT NULL DEFAULT 30 CHECK(loan_term_days BETWEEN 1 AND 365),
 status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','open','closing','closed','cancelled')),
 pool_balance INTEGER NOT NULL DEFAULT 0 CHECK(pool_balance >= 0),
 created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 closed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS circle_cycle_active ON clarion_circle_cycles(circle_id, environment) WHERE status IN ('proposed','open','closing');
CREATE TABLE IF NOT EXISTS clarion_circle_holdings (
 cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), user_id TEXT NOT NULL REFERENCES users(id),
 shares INTEGER NOT NULL DEFAULT 0 CHECK(shares >= 0), paid INTEGER NOT NULL DEFAULT 0 CHECK(paid >= 0),
 PRIMARY KEY(cycle_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_loans (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 user_id TEXT NOT NULL REFERENCES users(id), request_key TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0),
 reason TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('requested','disbursed','repaid','declined','withdrawn')),
 interest_amount INTEGER NOT NULL DEFAULT 0 CHECK(interest_amount >= 0),
 term_days INTEGER NOT NULL CHECK(term_days BETWEEN 1 AND 365),
 repaid INTEGER NOT NULL DEFAULT 0 CHECK(repaid >= 0 AND repaid <= amount+interest_amount),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), disbursed_at TEXT, due_at TEXT,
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
 kind TEXT NOT NULL CHECK(kind IN ('shares','loan','repayment','shareout','adjustment')), reference_id TEXT NOT NULL,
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
 ledger_balance INTEGER NOT NULL, journal_count INTEGER NOT NULL, journal_balance INTEGER NOT NULL, pending_collections INTEGER NOT NULL,
 pending_amount INTEGER NOT NULL, review_amount INTEGER NOT NULL, open_loans INTEGER NOT NULL,
 outstanding_principal INTEGER NOT NULL, outstanding_interest INTEGER NOT NULL, unpaid_shareout INTEGER NOT NULL,
 former_member_principal INTEGER NOT NULL, former_member_outstanding INTEGER NOT NULL, unresolved_corrections INTEGER NOT NULL,
 note TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now'))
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

-- Two active independent finance officers approve the exact immutable proposed cycle.
CREATE TABLE IF NOT EXISTS clarion_circle_open_votes (
 cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), PRIMARY KEY(cycle_id,user_id)
);
-- Private invitations are explicit recipient consent; finance mandates are distinct
-- from existing meeting-admin powers.
CREATE TABLE IF NOT EXISTS clarion_circle_member_invitations (
 id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
 inviter_id TEXT NOT NULL REFERENCES users(id), target_id TEXT NOT NULL REFERENCES users(id),
 role TEXT NOT NULL CHECK(role IN ('member','admin')),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','declined','revoked')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), responded_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS circle_pending_invitation ON clarion_circle_member_invitations(circle_id,target_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS clarion_circle_invitation_approvals (
 invitation_id TEXT NOT NULL REFERENCES clarion_circle_member_invitations(id),
 officer_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(invitation_id,officer_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_finance_officers (
 circle_id TEXT NOT NULL REFERENCES clarion_circles(id), user_id TEXT NOT NULL REFERENCES users(id),
 invitation_id TEXT NOT NULL REFERENCES clarion_circle_member_invitations(id),
 mandated_at TEXT NOT NULL DEFAULT(datetime('now')), revoked_at TEXT, PRIMARY KEY(circle_id,user_id)
);

-- Wallet-only reversals retain the original confirmed collection and append a
-- balancing entry. No manual external provider settlement is accepted.
CREATE TABLE IF NOT EXISTS clarion_circle_wallet_adjustments (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 correction_id TEXT NOT NULL UNIQUE REFERENCES clarion_circle_correction_cases(id),
 collection_id TEXT NOT NULL UNIQUE REFERENCES clarion_circle_collections(id),
 beneficiary_id TEXT NOT NULL REFERENCES users(id), amount INTEGER NOT NULL CHECK(amount>0),
 method TEXT NOT NULL DEFAULT 'wallet_reversal' CHECK(method IN ('wallet_reversal','sandbox_external_wallet_return')),
 proposed_by TEXT NOT NULL REFERENCES users(id), reason TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','released','cancelled')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), released_at TEXT
);
CREATE TABLE IF NOT EXISTS clarion_circle_adjustment_votes (
 adjustment_id TEXT NOT NULL REFERENCES clarion_circle_wallet_adjustments(id),
 officer_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(adjustment_id,officer_id)
);

CREATE TABLE IF NOT EXISTS clarion_circle_founder_revocations (
 circle_id TEXT NOT NULL REFERENCES clarion_circles(id), user_id TEXT NOT NULL REFERENCES users(id),
 revoked_at TEXT NOT NULL DEFAULT(datetime('now')), PRIMARY KEY(circle_id,user_id)
);
CREATE TRIGGER IF NOT EXISTS circle_finance_membership_revocation
AFTER UPDATE OF role,status ON clarion_circle_members
WHEN OLD.role='admin' AND OLD.status='active' AND (NEW.role<>'admin' OR NEW.status<>'active')
BEGIN
 UPDATE clarion_circle_finance_officers SET revoked_at=datetime('now') WHERE circle_id=OLD.circle_id AND user_id=OLD.user_id AND revoked_at IS NULL;
 INSERT OR IGNORE INTO clarion_circle_founder_revocations(circle_id,user_id) SELECT OLD.circle_id,OLD.user_id WHERE EXISTS(SELECT 1 FROM clarion_circles WHERE id=OLD.circle_id AND created_by=OLD.user_id);
END;
CREATE TRIGGER IF NOT EXISTS circle_finance_journal_no_update BEFORE UPDATE ON clarion_circle_finance_journal BEGIN SELECT RAISE(ABORT,'finance journal is append-only'); END;
CREATE TRIGGER IF NOT EXISTS circle_finance_journal_no_delete BEFORE DELETE ON clarion_circle_finance_journal BEGIN SELECT RAISE(ABORT,'finance journal is append-only'); END;
CREATE TRIGGER IF NOT EXISTS circle_finance_report_no_update BEFORE UPDATE ON clarion_circle_reconciliation_reports BEGIN SELECT RAISE(ABORT,'reconciliation snapshots are append-only'); END;
CREATE TRIGGER IF NOT EXISTS circle_finance_report_no_delete BEFORE DELETE ON clarion_circle_reconciliation_reports BEGIN SELECT RAISE(ABORT,'reconciliation snapshots are append-only'); END;

CREATE TRIGGER IF NOT EXISTS circle_cycle_rules_immutable BEFORE UPDATE OF circle_id,environment,name,share_price,max_loan_multiple,reserve_amount,interest_bps,loan_term_days ON clarion_circle_cycles BEGIN SELECT RAISE(ABORT,'proposed cycle rules are immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_loan_terms_immutable BEFORE UPDATE OF cycle_id,user_id,amount,interest_amount,term_days ON clarion_circle_loans BEGIN SELECT RAISE(ABORT,'loan terms are immutable'); END;

-- Exiting revokes not-yet-issued borrowing authorization but retains all
-- settled holdings, receipts, outstanding loans and share-out entitlements.
CREATE TRIGGER IF NOT EXISTS circle_finance_member_exit
AFTER UPDATE OF status ON clarion_circle_members
WHEN OLD.status='active' AND NEW.status<>'active'
BEGIN
 UPDATE clarion_circle_loans SET status='withdrawn' WHERE user_id=OLD.user_id AND status='requested' AND cycle_id IN (SELECT id FROM clarion_circle_cycles WHERE circle_id=OLD.circle_id);
 UPDATE clarion_circle_collections SET status='failed' WHERE user_id=OLD.user_id AND method='wallet' AND kind='shares' AND status='pending' AND cycle_id IN (SELECT id FROM clarion_circle_cycles WHERE circle_id=OLD.circle_id);
END;

-- Provider status checks are append-only, and never contain phone, tokens,
-- raw upstream responses or manually editable payment outcome evidence.
CREATE TABLE IF NOT EXISTS clarion_circle_provider_checks (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 collection_id TEXT NOT NULL REFERENCES clarion_circle_collections(id),
 checked_by TEXT NOT NULL REFERENCES users(id),
 provider TEXT NOT NULL, lookup_reference TEXT NOT NULL,
 expected_amount INTEGER NOT NULL CHECK(expected_amount>0), currency TEXT NOT NULL CHECK(currency='UGX'),
 outcome TEXT NOT NULL CHECK(outcome IN ('pending','successful','failed','unknown','unavailable','unsupported')),
 evidence_kind TEXT NOT NULL CHECK(evidence_kind IN ('sandbox_mock','live_verification','none')),
 created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE INDEX IF NOT EXISTS circle_provider_check_lookup ON clarion_circle_provider_checks(collection_id,created_at DESC);
CREATE TRIGGER IF NOT EXISTS circle_provider_checks_immutable_update BEFORE UPDATE ON clarion_circle_provider_checks BEGIN SELECT RAISE(ABORT,'provider checks are append-only'); END;
CREATE TRIGGER IF NOT EXISTS circle_provider_checks_immutable_delete BEFORE DELETE ON clarion_circle_provider_checks BEGIN SELECT RAISE(ABORT,'provider checks are append-only'); END;
