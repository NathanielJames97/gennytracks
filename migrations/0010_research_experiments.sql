-- Paid experiment inputs and compact, server-computed results. Private by account.
CREATE TABLE research_experiments(
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  kind TEXT NOT NULL CHECK(kind IN ('sweep','cohort')),
  title TEXT NOT NULL,
  release_id TEXT NOT NULL,
  release_hash TEXT NOT NULL,
  inputs_json TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX research_experiments_account ON research_experiments(subject,kind,updated_at);
