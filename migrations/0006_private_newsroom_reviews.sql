CREATE TABLE IF NOT EXISTS private_newsroom_reviews (
  id TEXT PRIMARY KEY,
  scenario_id TEXT NOT NULL REFERENCES private_scenarios(id) ON DELETE CASCADE,
  owner_subject TEXT NOT NULL REFERENCES accounts(sub) ON DELETE CASCADE,
  review_title TEXT NOT NULL CHECK (length(review_title) BETWEEN 1 AND 80),
  review_state_json TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  includes_editorial_draft INTEGER NOT NULL CHECK (includes_editorial_draft IN (0, 1)),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS private_newsroom_reviews_owner_idx
  ON private_newsroom_reviews(owner_subject, scenario_id, created_at DESC);

CREATE INDEX IF NOT EXISTS private_newsroom_reviews_expiry_idx
  ON private_newsroom_reviews(expires_at);
