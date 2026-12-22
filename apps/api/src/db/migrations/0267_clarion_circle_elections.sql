-- Additive governance; election titles never grant meeting or wallet authority.
CREATE TABLE IF NOT EXISTS clarion_circle_elections (
 id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
 environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 office TEXT NOT NULL CHECK(office IN ('chair','vice_chair','secretary','treasurer','money_counter','mobilizer')),
 status TEXT NOT NULL DEFAULT 'nominations' CHECK(status IN ('nominations','voting','published','cancelled','invalidated')),
 created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 winner_id TEXT REFERENCES users(id), finished_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS circle_active_election ON clarion_circle_elections(circle_id,environment) WHERE status IN ('nominations','voting');
CREATE TABLE IF NOT EXISTS clarion_circle_election_roster (
 election_id TEXT NOT NULL REFERENCES clarion_circle_elections(id), user_id TEXT NOT NULL REFERENCES users(id),
 PRIMARY KEY(election_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_election_candidates (
 election_id TEXT NOT NULL REFERENCES clarion_circle_elections(id), user_id TEXT NOT NULL REFERENCES users(id),
 statement TEXT NOT NULL, PRIMARY KEY(election_id,user_id),
 FOREIGN KEY(election_id,user_id) REFERENCES clarion_circle_election_roster(election_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_election_ballots (
 election_id TEXT NOT NULL REFERENCES clarion_circle_elections(id), voter_id TEXT NOT NULL REFERENCES users(id),
 candidate_id TEXT REFERENCES users(id), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(election_id,voter_id),
 FOREIGN KEY(election_id,voter_id) REFERENCES clarion_circle_election_roster(election_id,user_id),
 FOREIGN KEY(election_id,candidate_id) REFERENCES clarion_circle_election_candidates(election_id,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_elected_offices (
 circle_id TEXT NOT NULL REFERENCES clarion_circles(id), environment TEXT NOT NULL CHECK(environment IN ('sandbox','live')),
 office TEXT NOT NULL CHECK(office IN ('chair','vice_chair','secretary','treasurer','money_counter','mobilizer')),
 election_id TEXT NOT NULL UNIQUE REFERENCES clarion_circle_elections(id),
 user_id TEXT NOT NULL REFERENCES users(id), revoked_at TEXT,
 PRIMARY KEY(circle_id,environment,office)
);
-- Changing membership invalidates the frozen electorate. Rejoining never
-- resurrects a former elected office. Audit history is retained.
CREATE TRIGGER IF NOT EXISTS circle_election_new_member AFTER INSERT ON clarion_circle_members
WHEN NEW.status='active' BEGIN
 UPDATE clarion_circle_elections SET status='invalidated',finished_at=datetime('now')
 WHERE circle_id=NEW.circle_id AND status IN ('nominations','voting');
END;
CREATE TRIGGER IF NOT EXISTS circle_election_membership_change AFTER UPDATE OF status ON clarion_circle_members
WHEN OLD.status<>NEW.status BEGIN
 UPDATE clarion_circle_elections SET status='invalidated',finished_at=datetime('now')
 WHERE circle_id=OLD.circle_id AND status IN ('nominations','voting');
 UPDATE clarion_circle_elected_offices SET revoked_at=datetime('now')
 WHERE circle_id=OLD.circle_id AND user_id=OLD.user_id AND NEW.status<>'active' AND revoked_at IS NULL;
END;
CREATE TRIGGER IF NOT EXISTS circle_election_ballot_no_update BEFORE UPDATE ON clarion_circle_election_ballots BEGIN SELECT RAISE(ABORT,'ballot is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_election_ballot_no_delete BEFORE DELETE ON clarion_circle_election_ballots BEGIN SELECT RAISE(ABORT,'ballot is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_election_candidate_no_update BEFORE UPDATE ON clarion_circle_election_candidates BEGIN SELECT RAISE(ABORT,'nomination is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_election_candidate_no_delete BEFORE DELETE ON clarion_circle_election_candidates BEGIN SELECT RAISE(ABORT,'nomination is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_election_roster_no_update BEFORE UPDATE ON clarion_circle_election_roster BEGIN SELECT RAISE(ABORT,'electorate is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_election_roster_no_delete BEFORE DELETE ON clarion_circle_election_roster BEGIN SELECT RAISE(ABORT,'electorate is immutable'); END;

-- Optional immutable per-cycle loan policy; legacy cycles retain the two
-- independent finance officer minimum. Elected titles are not mandates.
CREATE TABLE IF NOT EXISTS clarion_circle_cycle_loan_policy (
 cycle_id TEXT PRIMARY KEY REFERENCES clarion_circle_cycles(id),
 approval_count INTEGER NOT NULL CHECK(approval_count BETWEEN 2 AND 6),
 require_leadership INTEGER NOT NULL DEFAULT 0 CHECK(require_leadership IN (0,1))
);
CREATE TRIGGER IF NOT EXISTS circle_loan_policy_no_update BEFORE UPDATE ON clarion_circle_cycle_loan_policy BEGIN SELECT RAISE(ABORT,'loan policy is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_loan_policy_no_delete BEFORE DELETE ON clarion_circle_cycle_loan_policy BEGIN SELECT RAISE(ABORT,'loan policy is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_loan_policy_proposal_only BEFORE INSERT ON clarion_circle_cycle_loan_policy
WHEN NOT EXISTS(SELECT 1 FROM clarion_circle_cycles WHERE id=NEW.cycle_id AND status='proposed')
BEGIN SELECT RAISE(ABORT,'loan policy must be part of proposal'); END;
-- Retain the original vote even after mandate loss, but prevent it from
-- counting again if that member later obtains a fresh financial mandate.
CREATE TABLE IF NOT EXISTS clarion_circle_loan_vote_revocations (
 loan_id TEXT NOT NULL REFERENCES clarion_circle_loans(id),
 user_id TEXT NOT NULL REFERENCES users(id), revoked_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(loan_id,user_id)
);
CREATE TRIGGER IF NOT EXISTS circle_loan_vote_revoke_on_membership
AFTER UPDATE OF status,role ON clarion_circle_members
WHEN OLD.status='active' AND OLD.role='admin' AND (NEW.status<>'active' OR NEW.role<>'admin')
BEGIN
 INSERT OR IGNORE INTO clarion_circle_loan_vote_revocations(loan_id,user_id)
 SELECT v.loan_id,v.user_id FROM clarion_circle_loan_votes v JOIN clarion_circle_loans l ON l.id=v.loan_id JOIN clarion_circle_cycles cy ON cy.id=l.cycle_id
 WHERE v.user_id=OLD.user_id AND cy.circle_id=OLD.circle_id AND l.status='requested';
END;
CREATE TRIGGER IF NOT EXISTS circle_loan_vote_revocation_no_update BEFORE UPDATE ON clarion_circle_loan_vote_revocations BEGIN SELECT RAISE(ABORT,'vote revocation is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_loan_vote_revocation_no_delete BEFORE DELETE ON clarion_circle_loan_vote_revocations BEGIN SELECT RAISE(ABORT,'vote revocation is immutable'); END;
