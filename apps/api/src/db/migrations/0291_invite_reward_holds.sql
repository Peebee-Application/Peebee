-- Held invite rewards are not wallet balances and never cash out.
CREATE TABLE IF NOT EXISTS invite_reward_holds (
 invitee_id TEXT PRIMARY KEY REFERENCES users(id), referrer_id TEXT NOT NULL REFERENCES users(id), order_id TEXT NOT NULL UNIQUE REFERENCES orders(id), environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')), points INTEGER NOT NULL CHECK(points>0), point_value_ugx INTEGER NOT NULL CHECK(point_value_ugx>0), amount_ugx INTEGER NOT NULL CHECK(amount_ugx=points*point_value_ugx), state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','void')), created_at TEXT NOT NULL DEFAULT(datetime('now')), CHECK(invitee_id<>referrer_id));
CREATE INDEX IF NOT EXISTS invite_reward_holds_referrer ON invite_reward_holds(referrer_id,environment,created_at);
