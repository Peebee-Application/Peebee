-- Authenticated in-app short-menu sessions, not an operator callback.
CREATE TABLE IF NOT EXISTS clarion_circle_short_sessions (
 id TEXT PRIMARY KEY, circle_id TEXT NOT NULL REFERENCES clarion_circles(id), cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 user_id TEXT NOT NULL REFERENCES users(id), environment TEXT NOT NULL CHECK(environment='sandbox'), request_key TEXT NOT NULL,
 former INTEGER NOT NULL CHECK(former IN (0,1)), node TEXT NOT NULL, next_seq INTEGER NOT NULL DEFAULT 1,
 expires_at INTEGER NOT NULL, closed INTEGER NOT NULL DEFAULT 0 CHECK(closed IN (0,1)), created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(user_id,circle_id,cycle_id,request_key)
);
CREATE TABLE IF NOT EXISTS clarion_circle_short_steps (
 session_id TEXT NOT NULL REFERENCES clarion_circle_short_sessions(id), sequence INTEGER NOT NULL CHECK(sequence>0),
 choice TEXT NOT NULL, response_json TEXT NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY(session_id,sequence)
);
CREATE INDEX IF NOT EXISTS circle_short_steps_expiry ON clarion_circle_short_steps(expires_at);
CREATE TRIGGER IF NOT EXISTS circle_short_step_no_update BEFORE UPDATE ON clarion_circle_short_steps BEGIN SELECT RAISE(ABORT,'session step is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_short_session_scope_immutable BEFORE UPDATE OF circle_id,cycle_id,user_id,environment,request_key,former,expires_at ON clarion_circle_short_sessions BEGIN SELECT RAISE(ABORT,'session scope is immutable'); END;
CREATE TABLE IF NOT EXISTS clarion_circle_short_intents (
 id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES clarion_circle_short_sessions(id), sequence INTEGER NOT NULL,
 circle_id TEXT NOT NULL REFERENCES clarion_circles(id), cycle_id TEXT NOT NULL REFERENCES clarion_circle_cycles(id),
 user_id TEXT NOT NULL REFERENCES users(id), environment TEXT NOT NULL CHECK(environment='sandbox'),
 kind TEXT NOT NULL CHECK(kind IN ('shares','repayment','loan')), amount INTEGER NOT NULL CHECK(amount>0),
 shares INTEGER NOT NULL DEFAULT 0, loan_id TEXT REFERENCES clarion_circle_loans(id), expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT(datetime('now')),
 UNIQUE(session_id,sequence),
 CHECK((kind='shares' AND shares>0 AND loan_id IS NULL) OR (kind='repayment' AND shares=0 AND loan_id IS NOT NULL) OR (kind='loan' AND shares=0 AND loan_id IS NULL))
);
CREATE TRIGGER IF NOT EXISTS circle_short_intent_no_update BEFORE UPDATE ON clarion_circle_short_intents BEGIN SELECT RAISE(ABORT,'prepared intent is immutable'); END;
CREATE TRIGGER IF NOT EXISTS circle_short_intent_no_delete BEFORE DELETE ON clarion_circle_short_intents BEGIN SELECT RAISE(ABORT,'prepared intent history is immutable'); END;
