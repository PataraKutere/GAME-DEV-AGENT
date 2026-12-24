CREATE TABLE IF NOT EXISTS jobs (
 id TEXT PRIMARY KEY,
 idea TEXT NOT NULL,
 engine TEXT NOT NULL CHECK(engine IN ('canvas','three','godot')),
 status TEXT NOT NULL DEFAULT 'queued',
 created TEXT NOT NULL DEFAULT (datetime('now')),
 run_url TEXT,
 detail TEXT,
 project_id TEXT,
 resume_run TEXT,
 apk_url TEXT,
 artifact_url TEXT,
 synced_at INTEGER,
 recovered_by TEXT,
 progress_json TEXT,
 agent_progress_json TEXT,
 agent_progress_seq INTEGER NOT NULL DEFAULT 0,
 diagnostics_url TEXT,
 parent_job_id TEXT,
 resume_mode TEXT,
 diagnostic INTEGER NOT NULL DEFAULT 0 CHECK(diagnostic IN (0,1)),
 diagnostic_report_auth TEXT,
 dispatch_inputs_json TEXT,
 quota_report_run TEXT,
 cancel_requested_at INTEGER,
 cancel_sent_at INTEGER,
 dispatch_phase TEXT,
 gameplay_summary_json TEXT,
 gameplay_summary_attempt INTEGER,
 auto_resume_budget INTEGER NOT NULL DEFAULT 0,
 auto_resume_until INTEGER,
 auto_resume_due_at INTEGER,
 auto_resume_detail TEXT,
 quota_reason TEXT,
 quota_deferred_at INTEGER,
 green_gate_required INTEGER NOT NULL DEFAULT 0,
 first_error_fingerprint TEXT,
 error_run_id TEXT,
 error_run_attempt INTEGER,
 stopped_step TEXT,
 error_kind TEXT,
 apk_sha256 TEXT,
 repeated_error INTEGER,
 error_template_version TEXT,
 error_scope TEXT
);

CREATE TABLE IF NOT EXISTS projects (
 id TEXT PRIMARY KEY,
 repository TEXT NOT NULL,
 branch TEXT NOT NULL,
 memory TEXT NOT NULL DEFAULT '',
 updated TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_events (
 job_id TEXT NOT NULL,
 event_key TEXT NOT NULL,
 status TEXT NOT NULL,
 detail TEXT NOT NULL,
 progress_json TEXT,
 created_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(job_id,event_key)
);
-- The latest credential-free provider configuration/quota snapshot only.
CREATE TABLE IF NOT EXISTS provider_readiness (
 id INTEGER PRIMARY KEY CHECK (id=1),
 run_id TEXT NOT NULL,
 checked_at TEXT NOT NULL,
 details TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS provider_readiness_requests (
 id INTEGER PRIMARY KEY CHECK (id=1),
 requested_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS panel_sessions (
 id_hash TEXT PRIMARY KEY,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS panel_sessions_expiry ON panel_sessions(expires_at);

CREATE TABLE IF NOT EXISTS job_resume_requests (
 job_id TEXT PRIMARY KEY,
 request_id TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','claimed','sent','blocked')),
 created TEXT NOT NULL DEFAULT (datetime('now')),
 detail TEXT
);

CREATE TABLE IF NOT EXISTS green_apk_gates (
 run_id TEXT NOT NULL,run_attempt INTEGER NOT NULL,job_id TEXT,
 apk_sha256 TEXT NOT NULL,apk_bytes INTEGER NOT NULL,artifact_id TEXT NOT NULL,
 proof_json TEXT NOT NULL,verified_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(run_id,run_attempt)
);
CREATE INDEX IF NOT EXISTS green_gate_job ON green_apk_gates(job_id);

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
