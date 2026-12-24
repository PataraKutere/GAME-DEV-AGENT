-- Apply only once to databases already migrated through 0002.
ALTER TABLE jobs ADD COLUMN progress_json TEXT;
ALTER TABLE jobs ADD COLUMN diagnostics_url TEXT;
CREATE TABLE IF NOT EXISTS job_events (
 job_id TEXT NOT NULL,
 event_key TEXT NOT NULL,
 status TEXT NOT NULL,
 detail TEXT NOT NULL,
 progress_json TEXT,
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(job_id,event_key)
);
