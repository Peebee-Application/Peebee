-- Dish page reviews drawer: anyone signed in can like or recommend a dish; reviews stay order-gated.
CREATE TABLE IF NOT EXISTS food_item_reactions (
  id TEXT PRIMARY KEY,
  menu_item_id TEXT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('like', 'recommend')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (menu_item_id, customer_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_food_item_reactions_item_kind ON food_item_reactions(menu_item_id, kind);

-- Existing "I recommend this dish" ticks on reviews become recommend reactions, so counts carry over.
INSERT OR IGNORE INTO food_item_reactions (id, menu_item_id, customer_id, kind, created_at)
SELECT 'reaction_' || lower(hex(randomblob(12))), menu_item_id, customer_id, 'recommend', created_at
FROM food_item_reviews
WHERE recommended = 1;
