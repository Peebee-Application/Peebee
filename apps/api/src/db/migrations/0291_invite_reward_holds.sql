-- Held invite rewards are not wallet balances and never cash out.
CREATE TABLE IF NOT EXISTS invite_reward_holds (
 invitee_id TEXT NOT NULL REFERENCES users(id), referrer_id TEXT NOT NULL REFERENCES users(id), order_id TEXT NOT NULL UNIQUE REFERENCES orders(id), environment TEXT NOT NULL CHECK(environment IN ('live','sandbox')), points INTEGER NOT NULL CHECK(points>0), point_value_ugx INTEGER NOT NULL CHECK(point_value_ugx>0), amount_ugx INTEGER NOT NULL CHECK(amount_ugx=points*point_value_ugx), state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','released','void','reversed')), release_after TEXT NOT NULL,expires_days INTEGER NOT NULL CHECK(expires_days>=1), released_at TEXT, reversed_spent_ugx INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT(datetime('now')), CHECK(invitee_id<>referrer_id), PRIMARY KEY(invitee_id,environment));
CREATE INDEX IF NOT EXISTS invite_reward_holds_referrer ON invite_reward_holds(referrer_id,environment,created_at);

ALTER TABLE customer_offer_profiles ADD COLUMN invite_signup_points INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customer_offer_profiles ADD COLUMN invite_signup_environment TEXT;
ALTER TABLE credit_ledger ADD COLUMN restored_from_lot_id TEXT;
CREATE INDEX IF NOT EXISTS invite_credit_refunds ON credit_ledger(order_id,restored_from_lot_id,type);
