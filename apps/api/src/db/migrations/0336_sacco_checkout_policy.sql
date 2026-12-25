-- Checkout policy applies to new collections only. Existing payments can still reconcile.
CREATE TABLE IF NOT EXISTS sacco_checkout_policy (
  product TEXT NOT NULL CHECK(product IN ('circle','stage')),
  scope_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK(mode IN ('cash','digital','both')),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(product,scope_id)
);
