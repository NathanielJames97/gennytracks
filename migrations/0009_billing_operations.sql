-- Billing operations and evidence are isolated from the public atlas.
CREATE TABLE billing_contracts(
  subscription_id TEXT PRIMARY KEY REFERENCES billing_subscriptions(stripe_subscription_id),
  subject TEXT NOT NULL REFERENCES accounts(sub),
  initial_tier TEXT NOT NULL CHECK(initial_tier IN ('plus','pro')),
  started_at INTEGER NOT NULL,
  terms_version TEXT NOT NULL,
  first_amount INTEGER NOT NULL CHECK(first_amount>=0)
);
CREATE TABLE billing_notice_jobs(
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  subscription_id TEXT NOT NULL REFERENCES billing_subscriptions(stripe_subscription_id),
  kind TEXT NOT NULL CHECK(kind IN ('contract','cooling_off','renewal','end','cancellation_received')),
  payload_json TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','failed','obsolete')),
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER,
  sent_at INTEGER,
  last_error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX billing_notice_pending ON billing_notice_jobs(state,due_at,lease_until);
CREATE TABLE billing_cancellation_requests(
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  subscription_id TEXT NOT NULL REFERENCES billing_subscriptions(stripe_subscription_id),
  kind TEXT NOT NULL CHECK(kind IN ('end_at_period','cooling_off','statutory')),
  requested_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK(status IN ('received','provider_confirmed','resolved')),
  provider_confirmed_at INTEGER,
  resolved_at INTEGER,
  resolution TEXT
);
CREATE UNIQUE INDEX billing_cancellation_open ON billing_cancellation_requests(subscription_id,kind) WHERE status<>'resolved';
