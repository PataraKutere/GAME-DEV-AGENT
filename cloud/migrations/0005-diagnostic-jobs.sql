ALTER TABLE jobs ADD COLUMN diagnostic INTEGER NOT NULL DEFAULT 0 CHECK(diagnostic IN (0,1));
ALTER TABLE jobs ADD COLUMN diagnostic_report_auth TEXT;
