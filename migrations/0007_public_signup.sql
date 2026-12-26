CREATE TABLE IF NOT EXISTS signup_requests (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  consumed_by TEXT REFERENCES accounts(sub)
);
CREATE INDEX IF NOT EXISTS signup_requests_expiry ON signup_requests(expires_at);

CREATE TABLE IF NOT EXISTS password_reset_requests (
  subject TEXT PRIMARY KEY REFERENCES accounts(sub),
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS password_reset_expiry ON password_reset_requests(expires_at);
CREATE TABLE IF NOT EXISTS password_reset_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  created_at INTEGER NOT NULL
);
