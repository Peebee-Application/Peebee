-- 0 hidden, 1 searchable, 2 searchable with photo.
ALTER TABLE users ADD COLUMN discovery_visibility INTEGER NOT NULL DEFAULT 0 CHECK(discovery_visibility IN (0,1,2));
CREATE TABLE people_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  environment TEXT NOT NULL,
  sender TEXT NOT NULL REFERENCES users(id),
  recipient TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  campaign TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX people_received ON people_messages(environment,recipient,id);
CREATE INDEX people_sent ON people_messages(environment,sender,id);
