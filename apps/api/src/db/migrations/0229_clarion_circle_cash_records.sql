-- Circle cash record slice. Additive and inert until Admin enables it.
-- No wallet movements or payouts are created by these tables.
CREATE TABLE IF NOT EXISTS clarion_circle_cash_entries (
  id TEXT PRIMARY KEY,
  circle_id TEXT NOT NULL REFERENCES clarion_circles(id),
  member_id TEXT NOT NULL REFERENCES users(id),
  submitted_by TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('record','correction')),
  delta_ugx INTEGER NOT NULL CHECK(delta_ugx != 0),
  reference_entry_id TEXT REFERENCES clarion_circle_cash_entries(id),
  idempotency_key TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(circle_id,submitted_by,idempotency_key),
  CHECK((kind='record' AND delta_ugx>0 AND reference_entry_id IS NULL) OR (kind='correction' AND reference_entry_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_clarion_circle_cash_member ON clarion_circle_cash_entries(circle_id,member_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_clarion_circle_cash_pending ON clarion_circle_cash_entries(circle_id,created_at DESC);
CREATE TABLE IF NOT EXISTS clarion_circle_cash_reviews (
  entry_id TEXT PRIMARY KEY REFERENCES clarion_circle_cash_entries(id),
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('confirmed','rejected')),
  note TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS trg_clarion_cash_entries_immutable_update BEFORE UPDATE ON clarion_circle_cash_entries BEGIN SELECT RAISE(ABORT, 'cash entries are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_clarion_cash_entries_immutable_delete BEFORE DELETE ON clarion_circle_cash_entries BEGIN SELECT RAISE(ABORT, 'cash entries are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_clarion_cash_reviews_immutable_update BEFORE UPDATE ON clarion_circle_cash_reviews BEGIN SELECT RAISE(ABORT, 'cash reviews are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_clarion_cash_reviews_immutable_delete BEFORE DELETE ON clarion_circle_cash_reviews BEGIN SELECT RAISE(ABORT, 'cash reviews are append-only'); END;
