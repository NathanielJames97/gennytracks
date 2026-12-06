ALTER TABLE accounts ADD COLUMN account_kind TEXT NOT NULL DEFAULT 'legacy' CHECK (account_kind IN ('legacy', 'passkey'));

CREATE TABLE IF NOT EXISTS passkey_credentials (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  credential_id TEXT NOT NULL UNIQUE,
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports_json TEXT NOT NULL DEFAULT '[]',
  device_type TEXT NOT NULL CHECK (device_type IN ('singleDevice', 'multiDevice')),
  backed_up INTEGER NOT NULL DEFAULT 0 CHECK (backed_up IN (0, 1)),
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE INDEX IF NOT EXISTS passkey_credentials_subject_idx
  ON passkey_credentials(subject, created_at);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  state_hash TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('registration', 'add_passkey', 'login', 'owner_recovery')),
  subject TEXT,
  display_name TEXT NOT NULL DEFAULT '',
  recovery_hash TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);

CREATE INDEX IF NOT EXISTS webauthn_challenges_expiry_idx
  ON webauthn_challenges(expires_at);

CREATE TABLE IF NOT EXISTS site_owner (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  subject TEXT NOT NULL UNIQUE REFERENCES accounts(sub),
  established_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS owner_recovery_codes (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  subject TEXT NOT NULL UNIQUE REFERENCES accounts(sub),
  code_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_sub TEXT NOT NULL REFERENCES accounts(sub),
  action TEXT NOT NULL CHECK (action IN (
    'account_created', 'passkey_added', 'passkey_login', 'passkey_removed', 'owner_claimed',
    'owner_recovered', 'recovery_code_rotated'
  )),
  detail_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_audit_created_idx
  ON auth_audit_log(created_at DESC);
