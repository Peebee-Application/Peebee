-- Migration 0182: Laundry bags and stages. Peebee sells laundry bags in standard sizes (a normal store product);
-- a Wash & fold booking is one price per bag, for whatever fits in it within the bag policy. There is no weighing.
-- Like food, the customer and the laundry never meet: rider leg 1 brings the bag to the laundry, rider leg 2 takes it home.
-- Requires 0132. APPLY BY HAND.
--
-- Additive only. Existing prices and names are not touched. Until this is applied the new endpoints answer
-- "laundry_upgrade_pending", the catalogue falls back to the built-in bag policy, and booking keeps working.

-- Where a laundry order is: booked, received (at the laundry), washing, ready, delivery_requested (rider leg 2),
-- out_for_delivery, delivered (the customer's handover PIN on leg 2).
ALTER TABLE laundry_orders ADD COLUMN stage TEXT NOT NULL DEFAULT 'booked'
  CHECK (stage IN ('booked', 'received', 'washing', 'ready', 'delivery_requested', 'out_for_delivery', 'delivered'));
ALTER TABLE laundry_orders ADD COLUMN stage_at TEXT;

-- Bag policy breach: the laundry flags items that don't fit the bag policy (with a photo); they are charged per item
-- from the item price list once the customer approves, or come back as they are.
ALTER TABLE laundry_orders ADD COLUMN policy_status TEXT NOT NULL DEFAULT 'none'
  CHECK (policy_status IN ('none', 'awaiting_approval', 'approved', 'return_as_is'));
-- policy_kind: 'policy' (per-item charges for items outside the bag policy) or 'counter' (a new total for an order
-- sent without approved Peebee bags). policy_extra_ugx is the change to the order total; a counter can lower it.
ALTER TABLE laundry_orders ADD COLUMN policy_kind TEXT NOT NULL DEFAULT 'policy' CHECK (policy_kind IN ('policy', 'counter'));
ALTER TABLE laundry_orders ADD COLUMN policy_extra_ugx INTEGER NOT NULL DEFAULT 0;
ALTER TABLE laundry_orders ADD COLUMN policy_items TEXT NOT NULL DEFAULT '[]';
ALTER TABLE laundry_orders ADD COLUMN policy_note TEXT;
ALTER TABLE laundry_orders ADD COLUMN policy_photo_id TEXT;
ALTER TABLE laundry_orders ADD COLUMN policy_flagged_at TEXT;
ALTER TABLE laundry_orders ADD COLUMN policy_resolved_at TEXT;
-- Wash & fold: the customer's answer to "Using approved Peebee bags?" (NULL when not asked). Shown to the laundry.
ALTER TABLE laundry_orders ADD COLUMN has_approved_bag INTEGER CHECK (has_approved_bag IN (0, 1));

-- Bag policy per package, set in Admin: size text, what is allowed and not allowed, the Popular flag,
-- and the store product that sells the bag itself.
ALTER TABLE laundry_packages ADD COLUMN capacity TEXT NOT NULL DEFAULT '';
ALTER TABLE laundry_packages ADD COLUMN popular INTEGER NOT NULL DEFAULT 0;
ALTER TABLE laundry_packages ADD COLUMN included TEXT NOT NULL DEFAULT '[]';
ALTER TABLE laundry_packages ADD COLUMN not_allowed TEXT NOT NULL DEFAULT '[]';
ALTER TABLE laundry_packages ADD COLUMN bag_product_id TEXT;

UPDATE laundry_packages SET capacity = 'Fits about 8 shirts', included = '["T-shirts and shirts","Underwear and socks","Light trousers and skirts","Light dresses"]',
  not_allowed = '["Jeans","Jackets and coats","Duvets and blankets","Shoes","Heavy items"]' WHERE id = 'lp_single';
UPDATE laundry_packages SET capacity = 'Fits about 20 shirts', popular = 1, included = '["T-shirts and shirts","Underwear and socks","Light trousers and skirts","Light dresses"]',
  not_allowed = '["Jeans","Jackets and coats","Duvets and blankets","Shoes","Heavy items"]' WHERE id = 'lp_couple';
UPDATE laundry_packages SET capacity = 'Fits about 35 shirts', included = '["T-shirts and shirts","Underwear and socks","Light trousers and skirts","Light dresses","Bedsheets and towels"]',
  not_allowed = '["Jeans","Jackets and coats","Duvets and blankets","Shoes","Heavy items"]' WHERE id = 'lp_family';
UPDATE laundry_packages SET capacity = '1 duvet or blanket', included = '["One duvet, comforter or blanket"]' WHERE id = 'lp_duvet';

-- New items (UGX placeholders until confirmed; admin edits them under Work > Laundry). Categories drive the chips:
-- traditional, suits, home, school, shoes. Existing items keep their prices. These prices are also what a bag-policy
-- breach charges per item.
INSERT OR IGNORE INTO laundry_items (id, name, category, wash_price_ugx, dry_clean_price_ugx, iron_price_ugx, max_count, sort_order, active) VALUES
  ('li_gomesi', 'Gomesi', 'traditional', NULL, 25000, 10000, 20, 2, 1),
  ('li_kanzu', 'Kanzu', 'traditional', NULL, 12000, 5000, 20, 4, 1),
  ('li_school_uniform', 'School uniform', 'school', NULL, 8000, 3000, 30, 125, 1),
  ('li_bedsheet_set', 'Bedsheet set', 'home', NULL, 10000, 4000, 20, 175, 1),
  ('li_curtains', 'Curtains (pair)', 'home', NULL, 22000, NULL, 20, 176, 1),
  ('li_duvet_single', 'Duvet (single)', 'home', NULL, 20000, NULL, 10, 177, 1),
  ('li_duvet_king', 'Duvet (king)', 'home', NULL, 28000, NULL, 10, 178, 1),
  ('li_shoes', 'Shoes (pair)', 'shoes', NULL, 15000, NULL, 20, 195, 1);
