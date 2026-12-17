-- Clarion quick giving: tap-to-give UGX amounts on every Clarion fund call.
--
-- Admin › Settings › Channels keeps the master list (each amount switched on or off) and how many amounts one
-- call may show (maxPerCall, 5 by default). Creators pick up to that many of the switched-on amounts when they
-- start or edit a campaign; a call with no pick shows Admin's switched-on amounts. Givers can always type
-- another amount, so these are shortcuts only.
--
-- Apply after 0203_spaces_catalogue_rollout.sql. Code reads both with fallbacks, so it is safe to deploy first.

-- The creator's pick for one call: a JSON array of whole UGX amounts, e.g. [5000,10000,25000]. NULL = Admin's amounts.
ALTER TABLE causes ADD COLUMN quick_giving_amounts TEXT;

-- The Admin master list. Kept apart from channels_config because it is a list of amounts with their own switches.
INSERT OR IGNORE INTO settings (key, value) VALUES (
  'clarion_quick_giving',
  '{"maxPerCall":5,"amounts":[{"amountUgx":5000,"active":true},{"amountUgx":10000,"active":true},{"amountUgx":25000,"active":true},{"amountUgx":50000,"active":true},{"amountUgx":100000,"active":true},{"amountUgx":250000,"active":false}]}'
);
