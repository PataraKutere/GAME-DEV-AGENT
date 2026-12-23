CREATE TABLE IF NOT EXISTS jobs (
 id TEXT PRIMARY KEY,
 idea TEXT NOT NULL,
 engine TEXT NOT NULL CHECK(engine IN ('canvas','three','godot')),
 status TEXT NOT NULL DEFAULT 'queued',
 created TEXT NOT NULL DEFAULT (datetime('now')),
 run_url TEXT,
 detail TEXT
);
