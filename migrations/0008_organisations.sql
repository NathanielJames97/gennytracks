-- Organisational workspace. Payment remains with the contracted billing account.
CREATE TABLE organisations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  licence_kind TEXT NOT NULL CHECK(licence_kind IN ('educational','commercial')),
  billing_subject TEXT NOT NULL REFERENCES accounts(sub),
  seat_limit INTEGER NOT NULL CHECK(seat_limit BETWEEN 1 AND 200),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused')),
  pilot_expires_at INTEGER,
  created_by TEXT NOT NULL REFERENCES accounts(sub),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX organisations_billing_subject ON organisations(billing_subject);
CREATE TABLE organisation_members (
  org_id TEXT NOT NULL REFERENCES organisations(id),
  subject TEXT NOT NULL REFERENCES accounts(sub),
  role TEXT NOT NULL CHECK(role IN ('admin','editor','viewer')),
  joined_at INTEGER NOT NULL,
  accepted_invite_hash TEXT,
  PRIMARY KEY(org_id,subject)
);
CREATE INDEX organisation_members_subject ON organisation_members(subject);
CREATE TABLE organisation_invites (
  token_hash TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id),
  email TEXT NOT NULL COLLATE NOCASE,
  role TEXT NOT NULL CHECK(role IN ('admin','editor','viewer')),
  created_by TEXT NOT NULL REFERENCES accounts(sub),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_by TEXT REFERENCES accounts(sub),
  consumed_at INTEGER,
  revoked_at INTEGER
);
CREATE UNIQUE INDEX organisation_invites_open ON organisation_invites(org_id,email) WHERE consumed_at IS NULL AND revoked_at IS NULL;
CREATE INDEX organisation_invites_org ON organisation_invites(org_id,expires_at);
CREATE TABLE organisation_projects (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organisations(id),
  name TEXT NOT NULL,
  head_revision TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version>=1),
  created_by TEXT NOT NULL REFERENCES accounts(sub),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  archived_at INTEGER
);
CREATE INDEX organisation_projects_org ON organisation_projects(org_id,updated_at);
CREATE TABLE organisation_revisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES organisation_projects(id),
  version INTEGER NOT NULL CHECK(version>=1),
  name TEXT NOT NULL,
  state_json TEXT NOT NULL,
  release_pin TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES accounts(sub),
  created_at INTEGER NOT NULL,
  restored_from TEXT,
  UNIQUE(project_id,version)
);
CREATE TABLE organisation_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id TEXT NOT NULL REFERENCES organisations(id),
  actor_sub TEXT NOT NULL REFERENCES accounts(sub),
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX organisation_audit_org ON organisation_audit(org_id,created_at);
