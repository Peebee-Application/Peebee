-- Financial audit Steps 1 & 2 remediation:
-- 1. Isolate Purpose Accounts by platform environment (live vs sandbox).
-- 2. Enforce uniqueness on wallet_ledger(user_id, idempotency_key) so concurrent
--    retries with the same idempotency key cannot double-post.

ALTER TABLE purpose_accounts ADD COLUMN environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox'));

CREATE INDEX IF NOT EXISTS idx_purpose_accounts_env_owner ON purpose_accounts(environment, owner_user_id, status);

DROP INDEX IF EXISTS idx_wallet_ledger_idempotency;
CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_ledger_idempotency
  ON wallet_ledger(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
