ALTER TABLE jobs ADD COLUMN green_gate_required INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS green_apk_gates (
 run_id TEXT NOT NULL,
 run_attempt INTEGER NOT NULL,
 job_id TEXT,
 apk_sha256 TEXT NOT NULL,
 apk_bytes INTEGER NOT NULL,
 artifact_id TEXT NOT NULL,
 proof_json TEXT NOT NULL,
 verified_at TEXT NOT NULL DEFAULT (datetime('now')),
 PRIMARY KEY(run_id,run_attempt)
);
CREATE INDEX IF NOT EXISTS green_gate_job ON green_apk_gates(job_id);
