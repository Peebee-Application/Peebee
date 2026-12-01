-- Migration 0178: indexes for the onboarding activation sweep.
-- APPLY BY HAND. Deployment does not run migrations. Safe to apply before or
-- after the matching code: the sweep stays correct without these indexes and
-- only reads fewer rows once they exist. Re-running does nothing.
--
-- The sweep used to start at users and read every user (about 181k rows) to
-- return a couple of accounts. onboarding_accounts.user_id is unique, so the
-- account table is the smaller side. idx_onboarding_accounts_unactivated is a
-- partial index of rows still awaiting activation, ordered by created_at, so
-- the sweep seeks that slice instead of scanning users.
--
-- users(status) is intentionally not indexed. That index makes the planner
-- walk every active user again, which is the read these indexes remove.
-- sales_agents.user_id is already the primary key; (user_id, enabled) keeps
-- the "is this agent enabled" probe a covering seek.

CREATE INDEX IF NOT EXISTS idx_onboarding_deliveries_account_status
  ON onboarding_deliveries(account_id, status);

CREATE INDEX IF NOT EXISTS idx_onboarding_accounts_unactivated
  ON onboarding_accounts(activated_at, created_at)
  WHERE activated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sales_agents_user_enabled
  ON sales_agents(user_id, enabled);
