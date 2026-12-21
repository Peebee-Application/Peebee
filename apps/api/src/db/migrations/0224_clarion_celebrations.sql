-- Sandbox pilot only. One optimistic version per card serializes changes,
-- including door admission, destination selection and mock receipts.
CREATE TABLE IF NOT EXISTS celebration_cards (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id),
 version INTEGER NOT NULL DEFAULT 0,
 state TEXT NOT NULL CHECK(json_valid(state) AND length(CAST(state AS BLOB)) < 1500000)
);
CREATE INDEX IF NOT EXISTS celebration_owner ON celebration_cards(owner);
CREATE TABLE IF NOT EXISTS celebration_photos (
 id TEXT PRIMARY KEY, card TEXT NOT NULL REFERENCES celebration_cards(id), jpeg TEXT NOT NULL
);
-- Local messaging sink. Never dispatched by the production notification worker.
CREATE TABLE IF NOT EXISTS celebration_outbox (
 id INTEGER PRIMARY KEY, recipient TEXT NOT NULL, card TEXT NOT NULL,
 message TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
