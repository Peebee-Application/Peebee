-- Eat venue homes (customer /restaurants, /kitchens, /streetfood, /bakeries):
-- signature dishes and a venue background scene. Every reader checks hasColumn(),
-- so the app keeps working before this runs (signature lists fall back to featured
-- dishes and venues keep the default scene).

-- A dish is a signature dish when signature_rank is set; the number is its place in
-- the venue's own "Signature dishes" list (1 = first). NULL = not a signature dish.
ALTER TABLE menu_items ADD COLUMN signature_rank INTEGER;
CREATE INDEX IF NOT EXISTS idx_menu_items_signature ON menu_items(restaurant_id, signature_rank) WHERE signature_rank IS NOT NULL;

-- The venue's own background photo behind its storefront: a daytime one and an
-- optional evening one for dark mode. R2 object keys, like cover_key.
ALTER TABLE restaurants ADD COLUMN background_key TEXT;
ALTER TABLE restaurants ADD COLUMN background_dark_key TEXT;
