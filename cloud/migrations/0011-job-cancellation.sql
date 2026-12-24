ALTER TABLE jobs ADD COLUMN cancel_requested_at INTEGER;
ALTER TABLE jobs ADD COLUMN cancel_sent_at INTEGER;
ALTER TABLE jobs ADD COLUMN dispatch_phase TEXT;
