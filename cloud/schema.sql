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
 recovered_by TEXT
);

CREATE TABLE IF NOT EXISTS projects (
 id TEXT PRIMARY KEY,
 repository TEXT NOT NULL,
 branch TEXT NOT NULL,
 memory TEXT NOT NULL DEFAULT '',
 updated TEXT NOT NULL DEFAULT (datetime('now'))
);
