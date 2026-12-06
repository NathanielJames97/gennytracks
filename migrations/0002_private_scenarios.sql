CREATE TABLE IF NOT EXISTS private_scenarios (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  state_json TEXT NOT NULL,
  release_pin TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS private_scenarios_owner_idx
  ON private_scenarios(subject, updated_at DESC);
