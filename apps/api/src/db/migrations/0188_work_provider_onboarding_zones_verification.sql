-- Migration 0188: Structured Work provider onboarding, dedicated primary field,
-- working zones & service radius, identity/trade verification, and admin-controlled category limits.
--
-- APPLY BY HAND. Every column added here is checked with hasColumn() in the API before use,
-- so production code continues to work safely before this migration lands.

ALTER TABLE work_providers ADD COLUMN primary_field TEXT;
ALTER TABLE work_providers ADD COLUMN working_zones TEXT NOT NULL DEFAULT '[]';
ALTER TABLE work_providers ADD COLUMN service_radius_km INTEGER;
ALTER TABLE work_providers ADD COLUMN base_area TEXT;
ALTER TABLE work_providers ADD COLUMN experience_years INTEGER;
ALTER TABLE work_providers ADD COLUMN id_type TEXT;
ALTER TABLE work_providers ADD COLUMN id_number TEXT;
ALTER TABLE work_providers ADD COLUMN trade_cert TEXT;
ALTER TABLE work_providers ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'unsubmitted';

-- Admin-controlled onboarding rules:
-- - work_individual_max_categories: max distinct service categories an individual provider may select (default 3). Companies are unrestricted.
-- - work_provider_require_verification: when '1', API registration requires ID details and at least one working zone.
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('work_individual_max_categories', '3'),
  ('work_provider_require_verification', '0');
