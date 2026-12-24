ALTER TABLE jobs ADD COLUMN agent_progress_json TEXT;
ALTER TABLE jobs ADD COLUMN agent_progress_seq INTEGER NOT NULL DEFAULT 0;
