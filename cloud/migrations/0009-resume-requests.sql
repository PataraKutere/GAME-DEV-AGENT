CREATE TABLE IF NOT EXISTS job_resume_requests (
 job_id TEXT PRIMARY KEY,
 request_id TEXT NOT NULL UNIQUE,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','claimed','sent','blocked')),
 created TEXT NOT NULL DEFAULT (datetime('now')),
 detail TEXT
);
