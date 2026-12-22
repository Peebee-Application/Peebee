-- Explicit, revocable public previews for linked campaigns; never expose a private project identifier.
ALTER TABLE clarion_project_links ADD COLUMN preview_title TEXT;
ALTER TABLE clarion_project_links ADD COLUMN preview_summary TEXT;
ALTER TABLE clarion_project_links ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1));
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_current_campaign ON clarion_project_links(target_id) WHERE kind='campaign' AND active=1;
