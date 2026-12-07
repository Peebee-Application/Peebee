-- Migration 0187: Work domain depth, Ugandan market catalogue items, itemised quotes,
-- v2 on-site scope revisions, job boosting & aided discovery, saved jobs, and care reminders.
--
-- APPLY BY HAND. Every column and table added here is checked with hasColumn() / hasTable()
-- in the API before use, so production code continues to work safely before this migration lands.

ALTER TABLE work_jobs ADD COLUMN boost_tier TEXT;
ALTER TABLE work_jobs ADD COLUMN boosted_until TEXT;
ALTER TABLE work_jobs ADD COLUMN boost_fee_ugx INTEGER NOT NULL DEFAULT 0;
ALTER TABLE work_jobs ADD COLUMN urgent_bonus_ugx INTEGER NOT NULL DEFAULT 0;
ALTER TABLE work_jobs ADD COLUMN callout_guaranteed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE work_jobs ADD COLUMN completion_report TEXT;

ALTER TABLE work_offers ADD COLUMN quote_breakdown TEXT;

-- Pre-booking questions on an open quote (never reveals either party's phone number).
CREATE TABLE IF NOT EXISTS work_quote_questions (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES work_jobs(id),
  offer_id TEXT NOT NULL REFERENCES work_offers(id),
  sender_id TEXT NOT NULL REFERENCES users(id),
  sender_kind TEXT NOT NULL CHECK (sender_kind IN ('customer', 'provider')),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_work_quote_questions_offer ON work_quote_questions(offer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_work_quote_questions_job ON work_quote_questions(job_id, created_at);

-- On-site additional work proposals (v2+), keeping v1 approved work distinct.
CREATE TABLE IF NOT EXISTS work_scope_revisions (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES work_jobs(id),
  provider_id TEXT NOT NULL REFERENCES work_providers(id),
  version INTEGER NOT NULL DEFAULT 2,
  reason TEXT NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  extra_ugx INTEGER NOT NULL CHECK (extra_ugx > 0),
  photo_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_work_scope_revisions_job ON work_scope_revisions(job_id, created_at);

-- Provider bookmarks on open jobs.
CREATE TABLE IF NOT EXISTS work_saved_jobs (
  provider_id TEXT NOT NULL REFERENCES work_providers(id),
  job_id TEXT NOT NULL REFERENCES work_jobs(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (provider_id, job_id)
);
CREATE INDEX IF NOT EXISTS idx_work_saved_jobs_provider ON work_saved_jobs(provider_id, created_at DESC);

-- Non-auto-charging periodic care reminders (Confirm / Change date / Skip).
CREATE TABLE IF NOT EXISTS work_care_reminders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  service_type TEXT NOT NULL CHECK (service_type IN ('clean', 'fix')),
  trade_id TEXT,
  subservice_id TEXT,
  title TEXT NOT NULL,
  area TEXT,
  cadence_days INTEGER NOT NULL CHECK (cadence_days >= 7 AND cadence_days <= 730),
  next_due_at TEXT NOT NULL,
  prefill_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'sandbox')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_work_care_reminders_user ON work_care_reminders(user_id, status, next_due_at);

-- Seed new Ugandan Clean & Fix catalogue rows (Admin can edit prices or switch any off).
INSERT OR IGNORE INTO work_services (id, type, category, name, description, pricing_mode, unit_label, unit_price_ugx, callout_fee_ugx, min_quantity, max_quantity, sort_order, active) VALUES
  ('wsv_clean_fumigation_home', 'clean', 'fumigation', 'Home fumigation (cockroaches & bedbugs)', 'Licensed indoor & perimeter pest treatment, per bedroom (1–2 bed base)', 'fixed', 'bedroom', 60000, 0, 2, 10, 175, 1),
  ('wsv_clean_fumigation_termites', 'clean', 'fumigation', 'Termite, rodent & bee control', 'Targeted compound, roof or ant-hill treatment; priced after inspection', 'quote', 'job', 0, 15000, 1, 1, 178, 1),
  ('wsv_clean_compound_slash', 'clean', 'compound', 'Compound slashing, edging & sweeping', 'Lawn mowing / brush-cutter slashing & sweeping per standard 50×100 ft plot', 'fixed', 'plot', 45000, 0, 1, 6, 180, 1),
  ('wsv_clean_hedge_garden', 'clean', 'compound', 'Hedge trimming & flower-bed weeding', 'Ornamental hedge shaping, pruning & garden bed tidy-up', 'fixed', 'visit', 40000, 0, 1, 4, 183, 1),
  ('wsv_clean_water_tank', 'clean', 'household', 'Overhead water tank wash & disinfection', 'Drain, scrub sediment & chlorine-rinse up to 2,000L tank', 'fixed', 'tank', 100000, 0, 1, 6, 186, 1),
  ('wsv_fix_solar', 'fix', 'solar-power', 'Solar & Power', 'Solar inverters, batteries, roof panels & backup generators.', 'quote', 'job', 0, 0, 1, 1, 205, 1),
  ('wsv_fix_ac', 'fix', 'ac-cooling', 'AC & Cooling', 'Split AC servicing, deep coil wash, regassing & mounting.', 'quote', 'job', 0, 0, 1, 1, 210, 1),
  ('wsv_fix_welding', 'fix', 'welding', 'Welding & Metal', 'On-site steel gate repair, rollers, burglar proofing & car shades.', 'quote', 'job', 0, 0, 1, 1, 215, 1),
  ('wsv_fix_carpentry', 'fix', 'carpentry', 'Carpentry', 'Doors, locks, kitchen cabinets, wardrobes & furniture.', 'quote', 'job', 0, 0, 1, 1, 220, 1),
  ('wsv_fix_painting', 'fix', 'painting', 'Painting', 'Interior room repainting, damp wall treatment & tile repairs.', 'quote', 'job', 0, 0, 1, 1, 225, 1);

-- Seed Admin-controlled boost, bonus, utility surcharge & care reminder defaults.
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('work_boost_enabled', '1'),
  ('work_boost_priority_ugx', '5000'),
  ('work_boost_wide_ugx', '10000'),
  ('work_boost_radius_multiplier', '2'),
  ('work_boost_auto_invite_count', '5'),
  ('work_urgent_bonus_options_ugx', '10000,20000,35000'),
  ('work_urgent_bonus_commission_percent', '0'),
  ('work_callout_guarantee_enabled', '1'),
  ('work_care_reminders_enabled', '1'),
  ('work_clean_water_fee_ugx', '15000'),
  ('work_clean_power_fee_ugx', '15000'),
  ('work_clean_haul_away_fee_ugx', '25000');
