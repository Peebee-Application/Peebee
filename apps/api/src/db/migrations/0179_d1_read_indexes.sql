-- Migration 0179: indexes for the reads that were scanning D1.
-- APPLY BY HAND. Deployment does not run migrations. Safe to apply before or
-- after the matching code, and safe to re-run. The queries stay correct
-- without these indexes; they read fewer rows once the indexes exist.
--
-- This file includes the indexes from 0178_onboarding_sweep_indexes.sql
-- (IF NOT EXISTS). Applying 0178 as well is harmless. Applying this file
-- is enough for both.
--
-- users(status) is intentionally not indexed. That index makes the onboarding
-- sweep walk every active user again.

-- 0178: onboarding activation sweep.
CREATE INDEX IF NOT EXISTS idx_onboarding_deliveries_account_status
  ON onboarding_deliveries(account_id, status);

CREATE INDEX IF NOT EXISTS idx_onboarding_accounts_unactivated
  ON onboarding_accounts(activated_at, created_at)
  WHERE activated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sales_agents_user_enabled
  ON sales_agents(user_id, enabled);

-- Newest failed payments for GET /v1/admin/integrations. The partial index is
-- only failed rows, ordered by created_at, so the ten-row read can stop.
CREATE INDEX IF NOT EXISTS idx_payments_failed_created
  ON payments(created_at DESC, order_id)
  WHERE status = 'failed';

-- Late-watch flag and reconciliation lookup by payment id.
CREATE INDEX IF NOT EXISTS idx_provider_operations_business
  ON provider_operations(business_type, business_id, created_at DESC);

-- Pending top-up sweeps. Terminal rows stay out of the index.
CREATE INDEX IF NOT EXISTS idx_wallet_topups_pending
  ON wallet_topups(created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_rider_wallet_topups_pending
  ON rider_wallet_topups(created_at)
  WHERE status = 'pending';

-- Pending service-booking payments.
CREATE INDEX IF NOT EXISTS idx_service_payments_pending
  ON service_payments(created_at)
  WHERE status = 'pending';

-- Admin order list: newest orders in one environment, without sorting them all.
CREATE INDEX IF NOT EXISTS idx_orders_environment_updated
  ON orders(environment, updated_at DESC);

-- Per-customer order count and "city" lookup. Without this, each customer
-- walks every order in the environment.
CREATE INDEX IF NOT EXISTS idx_orders_customer_environment
  ON orders(customer_id, environment, created_at DESC);
