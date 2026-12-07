-- Product page: verified product reviews and saved (hearted) products.
-- Checkout records which store product each bag line came from, so a review can be tied to a real purchase.
ALTER TABLE list_items ADD COLUMN source_product_id TEXT;
CREATE INDEX IF NOT EXISTS idx_list_items_source_product ON list_items(source_product_id);

CREATE TABLE IF NOT EXISTS store_product_reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES store_products(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id),
  customer_id TEXT NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (product_id, customer_id)
);
CREATE INDEX IF NOT EXISTS idx_store_product_reviews_product ON store_product_reviews(product_id, updated_at);

CREATE TABLE IF NOT EXISTS saved_products (
  customer_id TEXT NOT NULL REFERENCES users(id),
  product_id TEXT NOT NULL REFERENCES store_products(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (customer_id, product_id)
);
CREATE INDEX IF NOT EXISTS idx_saved_products_customer ON saved_products(customer_id, created_at);
