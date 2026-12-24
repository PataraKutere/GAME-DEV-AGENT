-- The latest credential-free provider configuration/quota snapshot only.
CREATE TABLE IF NOT EXISTS provider_readiness (
 id INTEGER PRIMARY KEY CHECK (id=1),
 run_id TEXT NOT NULL,
 checked_at TEXT NOT NULL,
 details TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS provider_readiness_requests (
 id INTEGER PRIMARY KEY CHECK (id=1),
 requested_at INTEGER NOT NULL
);
