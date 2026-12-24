-- Additive only. Keep 0015 memory and historical job metadata unchanged.
ALTER TABLE jobs ADD COLUMN error_template_version TEXT;
ALTER TABLE jobs ADD COLUMN error_scope TEXT;
CREATE TABLE IF NOT EXISTS build_error_memory_v2 (
 engine TEXT NOT NULL, template_version TEXT NOT NULL, scope TEXT NOT NULL,
 fingerprint TEXT NOT NULL, first_job_id TEXT NOT NULL, first_run_id TEXT NOT NULL,
 first_run_attempt INTEGER NOT NULL, stopped_step TEXT NOT NULL, error_kind TEXT NOT NULL,
 first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(engine,template_version,scope,fingerprint)
);
CREATE INDEX IF NOT EXISTS build_error_memory_v2_expiry ON build_error_memory_v2(first_seen_at);
CREATE TABLE IF NOT EXISTS job_quality_metrics (
 job_id TEXT PRIMARY KEY,run_id TEXT NOT NULL,run_attempt INTEGER NOT NULL,
 completed_at TEXT NOT NULL,first_pass INTEGER NOT NULL CHECK(first_pass IN (0,1)),
 early_stop INTEGER NOT NULL CHECK(early_stop IN (0,1)),repairs INTEGER NOT NULL CHECK(repairs BETWEEN 0 AND 4)
);
CREATE INDEX IF NOT EXISTS job_quality_metrics_completed ON job_quality_metrics(completed_at);
CREATE TABLE IF NOT EXISTS gda_schema_version (id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL);
INSERT INTO gda_schema_version(id,version) VALUES(1,16) ON CONFLICT(id) DO UPDATE SET version=excluded.version WHERE gda_schema_version.version<excluded.version;
