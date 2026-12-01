-- The two-minute onboarding retry sweep repeatedly filters unfinished
-- accounts and checks delivery status with correlated subqueries. Keep those
-- lookups on compact indexes instead of scanning every historical row.
CREATE INDEX IF NOT EXISTS idx_onboarding_accounts_pending_invite_due
  ON onboarding_accounts(last_invited_at, created_at, user_id, account_type)
  WHERE activated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_onboarding_deliveries_account_status
  ON onboarding_deliveries(account_id, status);
