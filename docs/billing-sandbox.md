# GennyTracks billing sandbox: setup and acceptance

This is a development candidate, not permission to publish or collect real
payments. Existing Pages project `gennytracks`, production `main`, existing
custom domain `https://gennytracks.co.uk`. Use a separate protected branch
preview. Do not point an untested build at production D1, reuse the LocalDates
Stripe account or expose a secret in Git, source JS, chat or logs.

## Runtime configuration

- New disposable preview D1, apply migrations 0001–0007 in order to the empty
  database, check ledger and tables. Do not blindly rerun migration SQL on the
  old preview DB (it already has some tables and no complete ledger).
- Pages preview-specific `BILLING_MODE=sandbox` and
  `BILLING_TEST_ORIGIN=https://<branch>.gennytracks.pages.dev`.
- Secrets: `STRIPE_SECRET_KEY` (least-privilege restricted **sandbox** key),
  `STRIPE_WEBHOOK_SECRET` (matching sandbox endpoint), `AUTH_RATE_LIMIT_SECRET`
  (random at least 32 chars). Never use the live LocalDates or GennyTracks key.
- Preview variables: `STRIPE_PLUS_PRICE_ID`, `STRIPE_PRO_PRICE_ID`,
  `STRIPE_INSTITUTIONAL_PRICE_ID`, `STRIPE_PORTAL_CONFIGURATION_ID` from the
  GennyTracks sandbox catalogue. Prices use GBP and recurring month, month,
  year intervals respectively. Portal permits Plus/Pro changes only, upgrades
  invoice immediately, cheaper changes scheduled at period end, and customers
  can update their card, view invoices and cancel at period end.
- Sandbox webhook endpoint `<preview>/api/billing/webhook`. Subscribe only to
  the events exported by `LIFECYCLE_EVENTS`. Configure the matching current
  API version; verify that site access rules do not block Stripe webhooks.
  Stripe Checkout success redirects never confer rights.
- Enable signup only on that preview: `SIGNUP_ENABLED=true`,
  `SIGNUP_ORIGIN` set to the exact same origin and `SIGNUP_TEST_RECIPIENTS`
  comma-separated addresses controlled by the testers. Set WebAuthn RP ID and
  origin accordingly if using passkeys. Production password login continues
  using its own cookie scope and credentials.
- Prefer `ACCOUNT_MAILER` service binding to a private Worker running
  `services/account-mailer/index.mjs`; configure `MAILER_MODE=sandbox`,
  `MAIL_ORIGIN` the exact preview origin, `MAIL_FROM` a verified GennyTracks
  sending address, `MAIL_TEST_RECIPIENTS` the same allowlist. No Worker public
  route, workers.dev or preview URL; the native EMAIL binding restricts sender
  and recipients. Email Sending must be enabled and DNS verified on the
  selected sending subdomain first. The REST fallback requires a dedicated
  Email Sending: Edit token, not a general Cloudflare API token.
- Owner bootstrap only in the empty preview database, never re-bootstrap the
  live owner; use an approved test address and short-lived setup token.

## Acceptance

Run `npm ci` against the lockfile, `npm run build`,
`node scripts/check-cohort-analysis.mjs` and
`node scripts/check-billing-research.mjs` after the build. Full Vitest suite
with sufficient timeout; then use the actual hosted preview for verification.

1. Signed-out user explores free data, sees all four prices with no real payment.
2. Real allowlisted email signup, choose password, reset once, old password and
   sessions rejected. No owner role created. Owner invite still works.
3. Plus sandbox Checkout loads correct £9, pays with test card, webhook confirms
   paid period, private save and swing range work; Pro cohort endpoint rejects.
4. Upgrade to Pro (£25), verify receipt/proration and webhook confirms new tier,
   cohort runs and source-bearing export; cancellation remains accessible only
   through paid period. Lower-tier/unauthenticated direct endpoint requests fail.
5. Failed initial payment/renewal, retry, duplicate and out-of-order delivery,
   unknown checkout result, refund, dispute and fraud flag. Verify current
   Stripe state and review holds. Confirm URLs, cookies, validation and logs do
   not expose credentials or private inputs.
6. Device/browser regression at phone and desktop widths and a current public
   research replay. Preserve unpublished mobile refinements when merging.

Production gateway is hard-disabled in this candidate. Before real launch:
verify institution product terms and team implementation, privacy/terms, account
recovery and retention, legal/tax settings, source reuse permissions, live
Stripe account and webhook, current production data and rollback. Explicit
release authorization is required before changing production.

## Organisation workspace development candidate
The separate `dev/institutional-workspace` branch adds migration 0008 for
organisations, named members, email-bound invitations, shared projects and
immutable revisions. It is not deployed and does not enable institutional
checkout. `ORGANISATIONS_ENABLED=true` is required in addition to the
sandbox origin flag. An owner can provision a time-bounded pilot for an
existing account, or a contracted paid licence for its unique billing account.
Seat limits are configurable and include the contract administrator. The
administrator cannot be removed/demoted; an invite grants access only to
the signed-in matching email and available seat. Editors can save and restore
versions; viewers cannot write. A stale update fails instead of replacing a
collaborator's work. Restoring creates a new revision. Membership removal and
expired or risk-held paid licences revoke server access.

The Teams view is reachable from Saved research; users save to a selected
organisation through the existing research or model save controls. The invite
link is private and manually delivered. Verify the UI workflow with multiple
signed-in accounts before enabling it in the preview. Exact annual contract
seat scope, tax/legal wording, paid institutional invoicing/fulfilment,
licence administration and account recovery still require completion; this
candidate does not make an organisation purchase available.

Local API rehearsal: `node scripts/check-organisations.mjs` (requires a
built research release). It uses the actual published data-release IDs and
an ephemeral database, with multiple test accounts, and checks seat capacity,
email matching, version conflicts, history/restore and revocation.
