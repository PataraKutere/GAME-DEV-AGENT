-- Apply once to databases migrated through 0003; nullable fields preserve all legacy rows.
ALTER TABLE jobs ADD COLUMN parent_job_id TEXT;
ALTER TABLE jobs ADD COLUMN resume_mode TEXT;
CREATE INDEX IF NOT EXISTS jobs_project_created ON jobs(project_id,created);
