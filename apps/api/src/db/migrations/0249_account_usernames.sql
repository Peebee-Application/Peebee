ALTER TABLE users ADD COLUMN username TEXT COLLATE NOCASE;

CREATE UNIQUE INDEX IF NOT EXISTS users_username_unique
  ON users(username) WHERE username IS NOT NULL;
