-- Optional, member-consented fixed fees/fines. Receipts feed the same
-- Circle pool and balanced wallet ledger; never add member shares.
CREATE TABLE IF NOT EXISTS clarion_circle_fine_rules (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 label TEXT NOT NULL, amount_ugx INTEGER NOT NULL CHECK(amount_ugx BETWEEN 1 AND 1000000),
 UNIQUE(cycle_id,label)
);
CREATE TRIGGER IF NOT EXISTS circle_fine_rule_proposed_only BEFORE INSERT ON clarion_circle_fine_rules
WHEN NOT EXISTS(SELECT 1 FROM clarion_circle_cycles WHERE id=NEW.cycle_id AND status='proposed' AND environment='sandbox')
BEGIN SELECT RAISE(ABORT,'fine rules are part of immutable sandbox cycle proposal'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_rule_no_update BEFORE UPDATE ON clarion_circle_fine_rules BEGIN SELECT RAISE(ABORT,'fine rules are immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_rule_no_delete BEFORE DELETE ON clarion_circle_fine_rules BEGIN SELECT RAISE(ABORT,'fine rules are immutable'); END;
CREATE TABLE IF NOT EXISTS clarion_circle_fines (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), member_id TEXT NOT NULL REFERENCES users(id),
 rule_id TEXT NOT NULL REFERENCES clarion_circle_fine_rules(id), created_by TEXT NOT NULL REFERENCES users(id),
 request_key TEXT NOT NULL, case_reference TEXT NOT NULL, evidence TEXT NOT NULL, amount_ugx INTEGER NOT NULL CHECK(amount_ugx>0),
 status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','assessed','rejected','disputed','waived','paid','paid_disputed','refund_authorized','refunded')),
 review_round INTEGER NOT NULL DEFAULT 0 CHECK(review_round>=0), created_at TEXT NOT NULL DEFAULT(datetime('now')), updated_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(cycle_id,created_by,request_key), UNIQUE(cycle_id,member_id,rule_id,case_reference),
 CHECK(created_by<>member_id)
);
CREATE TRIGGER IF NOT EXISTS circle_fine_terms_immutable BEFORE UPDATE OF cycle_id,member_id,rule_id,created_by,request_key,case_reference,evidence,amount_ugx ON clarion_circle_fines BEGIN SELECT RAISE(ABORT,'fine terms are immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_no_delete BEFORE DELETE ON clarion_circle_fines BEGIN SELECT RAISE(ABORT,'fine history is immutable'); END;
CREATE TABLE IF NOT EXISTS clarion_circle_fine_votes (
 fine_id TEXT NOT NULL REFERENCES clarion_circle_fines(id), review_round INTEGER NOT NULL,
 user_id TEXT NOT NULL REFERENCES users(id), decision TEXT NOT NULL CHECK(decision IN ('approve','reject','uphold','waive','refund','deny')),
 created_at TEXT NOT NULL DEFAULT(datetime('now')), PRIMARY KEY(fine_id,review_round,user_id)
);
CREATE TABLE IF NOT EXISTS clarion_circle_fine_vote_revocations (
 fine_id TEXT NOT NULL, review_round INTEGER NOT NULL,user_id TEXT NOT NULL, revoked_at TEXT NOT NULL DEFAULT(datetime('now')),
 PRIMARY KEY(fine_id,review_round,user_id),FOREIGN KEY(fine_id,review_round,user_id) REFERENCES clarion_circle_fine_votes(fine_id,review_round,user_id)
);
CREATE TRIGGER IF NOT EXISTS circle_fine_votes_no_update BEFORE UPDATE ON clarion_circle_fine_votes BEGIN SELECT RAISE(ABORT,'fine votes are immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_votes_no_delete BEFORE DELETE ON clarion_circle_fine_votes BEGIN SELECT RAISE(ABORT,'fine votes are immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_vote_revoked_on_exit AFTER UPDATE OF status,role ON clarion_circle_members
WHEN OLD.status='active' AND OLD.role='admin' AND (NEW.status<>'active' OR NEW.role<>'admin') BEGIN
 INSERT OR IGNORE INTO clarion_circle_fine_vote_revocations(fine_id,review_round,user_id)
 SELECT v.fine_id,v.review_round,v.user_id FROM clarion_circle_fine_votes v JOIN clarion_circle_fines f ON f.id=v.fine_id JOIN clarion_circle_cycles c ON c.id=f.cycle_id
 WHERE c.circle_id=OLD.circle_id AND v.user_id=OLD.user_id AND f.status IN ('proposed','disputed','paid_disputed','refund_authorized');
END;
CREATE TABLE IF NOT EXISTS clarion_circle_fine_disputes (
 id TEXT PRIMARY KEY, fine_id TEXT NOT NULL REFERENCES clarion_circle_fines(id), review_round INTEGER NOT NULL,
 raised_by TEXT NOT NULL REFERENCES users(id), note TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')), UNIQUE(fine_id,review_round)
);
CREATE TRIGGER IF NOT EXISTS circle_fine_dispute_no_update BEFORE UPDATE ON clarion_circle_fine_disputes BEGIN SELECT RAISE(ABORT,'fine disputes are immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_dispute_no_delete BEFORE DELETE ON clarion_circle_fine_disputes BEGIN SELECT RAISE(ABORT,'fine disputes are immutable'); END;
CREATE TABLE IF NOT EXISTS clarion_circle_fine_collections (
 id TEXT PRIMARY KEY, cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id), fine_id TEXT NOT NULL REFERENCES clarion_circle_fines(id),
 user_id TEXT NOT NULL REFERENCES users(id), request_key TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
 method TEXT NOT NULL CHECK(method IN ('wallet','mobile_money')),
 status TEXT NOT NULL CHECK(status IN ('pending','confirmed','review','failed')),
 provider TEXT, provider_ref TEXT, redirect_url TEXT, created_at TEXT NOT NULL DEFAULT(datetime('now')), confirmed_at TEXT,
 UNIQUE(cycle_id,user_id,request_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS circle_fine_one_payment ON clarion_circle_fine_collections(fine_id) WHERE status IN ('pending','review','confirmed');
CREATE TABLE IF NOT EXISTS clarion_circle_fine_provider_checks (
 id TEXT PRIMARY KEY, payment_id TEXT NOT NULL REFERENCES clarion_circle_fine_collections(id), actor_id TEXT NOT NULL REFERENCES users(id),
 provider TEXT NOT NULL, provider_ref TEXT NOT NULL, expected_amount INTEGER NOT NULL CHECK(expected_amount>0), currency TEXT NOT NULL CHECK(currency='UGX'),
 outcome TEXT NOT NULL CHECK(outcome IN ('successful','pending','failed','unknown','unavailable','unsupported')),
 created_at TEXT NOT NULL DEFAULT(datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS circle_fine_checks_no_update BEFORE UPDATE ON clarion_circle_fine_provider_checks BEGIN SELECT RAISE(ABORT,'fine provider evidence is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_checks_no_delete BEFORE DELETE ON clarion_circle_fine_provider_checks BEGIN SELECT RAISE(ABORT,'fine provider evidence is immutable'); END;
-- Separate explicit journal category; union with core journal for every
-- close/version, balance and reconciliation, never masquerade as repayment.
CREATE TABLE IF NOT EXISTS clarion_circle_fine_journal (
 id TEXT PRIMARY KEY,cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),user_id TEXT NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK(kind IN ('fine','fine_refund')),reference_id TEXT NOT NULL REFERENCES clarion_circle_fine_collections(id),
 amount INTEGER NOT NULL CHECK(amount<>0),created_at TEXT NOT NULL DEFAULT(datetime('now')),UNIQUE(kind,reference_id)
);
CREATE TRIGGER IF NOT EXISTS circle_fine_journal_no_update BEFORE UPDATE ON clarion_circle_fine_journal BEGIN SELECT RAISE(ABORT,'fine journal is append-only'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_journal_no_delete BEFORE DELETE ON clarion_circle_fine_journal BEGIN SELECT RAISE(ABORT,'fine journal is append-only'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_vote_revocation_no_update BEFORE UPDATE ON clarion_circle_fine_vote_revocations BEGIN SELECT RAISE(ABORT,'fine vote revocation is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_vote_revocation_no_delete BEFORE DELETE ON clarion_circle_fine_vote_revocations BEGIN SELECT RAISE(ABORT,'fine vote revocation is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_collection_terms_immutable BEFORE UPDATE OF cycle_id,fine_id,user_id,request_key,amount,method,provider ON clarion_circle_fine_collections BEGIN SELECT RAISE(ABORT,'fine collection terms are immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_fine_collection_no_delete BEFORE DELETE ON clarion_circle_fine_collections BEGIN SELECT RAISE(ABORT,'fine collection history is immutable'); END;
