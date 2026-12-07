-- Store details sheet (customer app /store/[id]): opening hours, the merchant's delivery time,
-- follows and per-store reviews. Every reader checks hasColumn()/hasTable(), so the app works
-- before this runs; each part of the sheet stays hidden until its data exists.

-- Weekly hours as {"days":[Mon..Sun]}, each {"open":"08:00","close":"20:00"} or null (closed).
ALTER TABLE stores ADD COLUMN opening_hours_json TEXT;
-- The merchant's own delivery time promise, in minutes. NULL = not set (hidden).
ALTER TABLE stores ADD COLUMN delivery_eta_min_minutes INTEGER;
ALTER TABLE stores ADD COLUMN delivery_eta_max_minutes INTEGER;

CREATE TABLE IF NOT EXISTS store_follows (
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (store_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_store_follows_user ON store_follows(user_id, created_at DESC);

-- One review per completed order with that store.
CREATE TABLE IF NOT EXISTS store_reviews (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  customer_id TEXT NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_store_reviews_store ON store_reviews(store_id, status, created_at DESC);
