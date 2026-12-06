-- Invite-only first-party accounts with PBKDF2 password credentials.
CREATE TABLE account_passwords (
  subject TEXT PRIMARY KEY REFERENCES accounts(sub) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  iterations INTEGER NOT NULL CHECK (iterations BETWEEN 100000 AND 1000000),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE account_invites (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  created_by TEXT REFERENCES accounts(sub),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  consumed_by TEXT REFERENCES accounts(sub),
  CHECK ((role = 'owner' AND created_by IS NULL) OR (role = 'member' AND created_by IS NOT NULL))
);

CREATE INDEX account_invites_expiry_idx ON account_invites(expires_at);
CREATE INDEX account_invites_email_idx ON account_invites(email, role);

CREATE TABLE owner_invite_setup (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  token_hash TEXT NOT NULL UNIQUE REFERENCES account_invites(token_hash),
  created_at INTEGER NOT NULL
);

CREATE TABLE auth_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts > 0),
  expires_at INTEGER NOT NULL
);

-- Expand the allowed session mechanism while preserving existing sessions.
CREATE TABLE sessions_new (
  token_hash TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  auth_method TEXT NOT NULL DEFAULT 'legacy'
    CHECK (auth_method IN ('legacy', 'passkey', 'password'))
);
INSERT INTO sessions_new (token_hash, subject, created_at, expires_at, revoked_at, auth_method)
  SELECT token_hash, subject, created_at, expires_at, revoked_at, auth_method FROM sessions;
DROP TABLE sessions;
ALTER TABLE sessions_new RENAME TO sessions;
CREATE INDEX sessions_subject_idx ON sessions(subject);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

-- Owner bootstrap invitations have no existing account to act as audit actor.
CREATE TABLE auth_audit_log_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_sub TEXT REFERENCES accounts(sub),
  action TEXT NOT NULL CHECK (action IN (
    'account_created', 'account_invited', 'owner_invite_created', 'password_login',
    'passkey_added', 'passkey_login', 'passkey_removed', 'owner_claimed',
    'owner_recovered', 'recovery_code_rotated'
  )),
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
INSERT INTO auth_audit_log_new (id, actor_sub, action, detail_json, created_at)
  SELECT id, actor_sub, action, detail_json, created_at FROM auth_audit_log;
DROP TABLE auth_audit_log;
ALTER TABLE auth_audit_log_new RENAME TO auth_audit_log;
CREATE INDEX auth_audit_created_idx ON auth_audit_log(created_at DESC);
