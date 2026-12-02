-- Migration 0182: Laundry stages, weighing and approval; package sizes in kg, a Popular flag and an "included" list;
-- new dry clean and ironing items with categories.
-- Requires 0132. APPLY BY HAND.
--
-- Additive only. Existing prices are not touched. Until this is applied the new endpoints answer
-- "laundry_upgrade_pending", the catalogue falls back to the built-in kg sizes, and booking keeps working.

-- Where a laundry order is: booked, picked up, weighed, washing, ready, out for delivery, delivered.
ALTER TABLE laundry_orders ADD COLUMN stage TEXT NOT NULL DEFAULT 'booked'
  CHECK (stage IN ('booked', 'picked_up', 'weighed', 'washing', 'ready', 'out_for_delivery', 'delivered'));
ALTER TABLE laundry_orders ADD COLUMN stage_at TEXT;
-- Weighing at pickup. The price difference is held (or refunded) only once the customer approves it.
ALTER TABLE laundry_orders ADD COLUMN weighed_kg REAL;
ALTER TABLE laundry_orders ADD COLUMN included_kg REAL;
ALTER TABLE laundry_orders ADD COLUMN extra_kg_ugx INTEGER NOT NULL DEFAULT 0;
-- Signed UGX: more than the booked price is held from the wallet, less is refunded.
ALTER TABLE laundry_orders ADD COLUMN weight_diff_ugx INTEGER NOT NULL DEFAULT 0;
ALTER TABLE laundry_orders ADD COLUMN weight_status TEXT NOT NULL DEFAULT 'none'
  CHECK (weight_status IN ('none', 'awaiting_approval', 'approved'));
ALTER TABLE laundry_orders ADD COLUMN booked_goods_ugx INTEGER;
ALTER TABLE laundry_orders ADD COLUMN weighed_at TEXT;
ALTER TABLE laundry_orders ADD COLUMN weight_approved_at TEXT;

-- Packages: sizes in kg, a Popular flag and what each one includes (a JSON list of short lines).
ALTER TABLE laundry_packages ADD COLUMN min_kg REAL;
ALTER TABLE laundry_packages ADD COLUMN max_kg REAL;
ALTER TABLE laundry_packages ADD COLUMN popular INTEGER NOT NULL DEFAULT 0;
ALTER TABLE laundry_packages ADD COLUMN included TEXT NOT NULL DEFAULT '[]';

-- The starting packages move to kg bags. Names change only where admin hasn't renamed them; prices stay as they are.
UPDATE laundry_packages SET min_kg = 1, max_kg = 5, included = '["Wash, dry and fold","Weighed at pickup","Boda pickup and delivery"]' WHERE id = 'lp_single';
UPDATE laundry_packages SET min_kg = 5, max_kg = 12, popular = 1, included = '["Wash, dry and fold","Weighed at pickup","Boda pickup and delivery"]' WHERE id = 'lp_couple';
UPDATE laundry_packages SET min_kg = 12, max_kg = 20, included = '["Wash, dry and fold","Weighed at pickup","Boda pickup and delivery"]' WHERE id = 'lp_family';
UPDATE laundry_packages SET included = '["Washed and dried flat","Boda pickup and delivery"]' WHERE id = 'lp_duvet';
UPDATE laundry_packages SET name = 'Small bag', description = '1 – 5 kg' WHERE id = 'lp_single' AND name = 'Single load';
UPDATE laundry_packages SET name = 'Medium bag', description = '5 – 12 kg' WHERE id = 'lp_couple' AND name = 'Couple load';
UPDATE laundry_packages SET name = 'Large bag', description = '12 – 20 kg' WHERE id = 'lp_family' AND name = 'Family load';
UPDATE laundry_packages SET description = '1 item' WHERE id = 'lp_duvet' AND description = 'Large comforter, blanket or duvet';

-- New items (UGX placeholders until confirmed; admin edits them under Work > Laundry). Categories drive the chips:
-- traditional, suits, home, school, shoes. Existing items keep their prices.
INSERT OR IGNORE INTO laundry_items (id, name, category, wash_price_ugx, dry_clean_price_ugx, iron_price_ugx, max_count, sort_order, active) VALUES
  ('li_gomesi', 'Gomesi', 'traditional', NULL, 25000, 10000, 20, 2, 1),
  ('li_kanzu', 'Kanzu', 'traditional', NULL, 12000, 5000, 20, 4, 1),
  ('li_school_uniform', 'School uniform', 'school', NULL, 8000, 3000, 30, 125, 1),
  ('li_bedsheet_set', 'Bedsheet set', 'home', NULL, 10000, 4000, 20, 175, 1),
  ('li_curtains', 'Curtains (pair)', 'home', NULL, 22000, NULL, 20, 176, 1),
  ('li_duvet_single', 'Duvet (single)', 'home', NULL, 20000, NULL, 10, 177, 1),
  ('li_duvet_king', 'Duvet (king)', 'home', NULL, 28000, NULL, 10, 178, 1),
  ('li_shoes', 'Shoes (pair)', 'shoes', NULL, 15000, NULL, 20, 195, 1);
