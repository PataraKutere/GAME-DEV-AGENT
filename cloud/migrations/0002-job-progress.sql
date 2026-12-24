-- Existing databases only: apply once after inspecting PRAGMA table_info(jobs).
ALTER TABLE jobs ADD COLUMN project_id TEXT;
ALTER TABLE jobs ADD COLUMN resume_run TEXT;
ALTER TABLE jobs ADD COLUMN apk_url TEXT;
ALTER TABLE jobs ADD COLUMN artifact_url TEXT;
ALTER TABLE jobs ADD COLUMN synced_at INTEGER;
ALTER TABLE jobs ADD COLUMN recovered_by TEXT;
CREATE TABLE IF NOT EXISTS projects (
 id TEXT PRIMARY KEY,
 repository TEXT NOT NULL,
 branch TEXT NOT NULL,
 memory TEXT NOT NULL DEFAULT '',
 updated TEXT NOT NULL DEFAULT (datetime('now'))
);
