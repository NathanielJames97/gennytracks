CREATE TABLE IF NOT EXISTS accounts (
  sub TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  picture_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_attempts (
  state_hash TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  return_to TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS oauth_attempts_expiry_idx ON oauth_attempts(expires_at);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS sessions_subject_idx ON sessions(subject);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS entitlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  scope TEXT NOT NULL CHECK (scope IN ('pilot_lab')),
  source TEXT NOT NULL CHECK (source IN ('manual')),
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
  granted_by TEXT NOT NULL REFERENCES accounts(sub),
  granted_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_by TEXT REFERENCES accounts(sub),
  revoked_at INTEGER,
  reason TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS entitlements_subject_scope_idx
  ON entitlements(subject, scope, status, expires_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_sub TEXT NOT NULL REFERENCES accounts(sub),
  action TEXT NOT NULL CHECK (action IN ('manual_grant', 'manual_revoke')),
  target_sub TEXT NOT NULL REFERENCES accounts(sub),
  detail_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_created_idx ON audit_log(created_at DESC);
