ALTER TABLE jobs ADD COLUMN auto_resume_budget INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN auto_resume_until INTEGER;
ALTER TABLE jobs ADD COLUMN auto_resume_due_at INTEGER;
ALTER TABLE jobs ADD COLUMN auto_resume_detail TEXT;
ALTER TABLE jobs ADD COLUMN quota_reason TEXT;
ALTER TABLE jobs ADD COLUMN quota_deferred_at INTEGER;
