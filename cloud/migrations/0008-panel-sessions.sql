CREATE TABLE IF NOT EXISTS panel_sessions (
 id_hash TEXT PRIMARY KEY,
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS panel_sessions_expiry ON panel_sessions(expires_at);
