ALTER TABLE jobs ADD COLUMN first_error_fingerprint TEXT;
ALTER TABLE jobs ADD COLUMN error_run_id TEXT;
ALTER TABLE jobs ADD COLUMN error_run_attempt INTEGER;
ALTER TABLE jobs ADD COLUMN stopped_step TEXT;
ALTER TABLE jobs ADD COLUMN error_kind TEXT;
ALTER TABLE jobs ADD COLUMN apk_sha256 TEXT;
ALTER TABLE jobs ADD COLUMN repeated_error INTEGER;
CREATE TABLE IF NOT EXISTS build_error_memory (
 engine TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 first_job_id TEXT NOT NULL,
 first_run_id TEXT NOT NULL,
 first_run_attempt INTEGER NOT NULL,
 stopped_step TEXT NOT NULL,
 error_kind TEXT NOT NULL,
 first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(engine,fingerprint)
);
