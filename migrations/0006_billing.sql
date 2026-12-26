-- Additive; existing accounts, invites, manual grants and private saves are unchanged.
CREATE TABLE IF NOT EXISTS billing_customers (
  subject TEXT PRIMARY KEY REFERENCES accounts(sub),
  customer_key TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  stripe_customer_id TEXT UNIQUE,
  sync_generation INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS billing_checkout_attempts (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  tier TEXT NOT NULL CHECK(tier IN ('plus', 'pro')),
  params_json TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending', 'complete', 'expired')),
  stripe_session_id TEXT UNIQUE,
  session_url TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS billing_checkout_one_pending
  ON billing_checkout_attempts(subject) WHERE state = 'pending';
CREATE TABLE IF NOT EXISTS billing_subscriptions (
  stripe_subscription_id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  tier TEXT NOT NULL CHECK(tier IN ('plus', 'pro', 'institutional')),
  status TEXT NOT NULL,
  paid_until INTEGER NOT NULL DEFAULT 0,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  observed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS billing_subscriptions_subject ON billing_subscriptions(subject);
CREATE TABLE IF NOT EXISTS billing_webhook_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS billing_risk_holds (
  charge_id TEXT PRIMARY KEY,
  subject TEXT NOT NULL REFERENCES accounts(sub),
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS billing_risk_subject ON billing_risk_holds(subject);
