# GennyTracks paid-beta production release candidate — 26 December 2026

This record pins the tested application and isolates the production activation
decision. It is **not** an instruction to charge customers or change production.

## Immutable candidate and current live baseline

| Item | Verified identity |
|---|---|
| Production Pages project | `gennytracks`; production branch `main` |
| Current canonical Pages deployment | `1c9d1a7e-ecb8-4462-b151-f664d3a936eb` |
| Current live source | `96ee1e1ec7937969b49515cf09e2937feb5f44e9` |
| Tested candidate source | `68d506b0611cfe6c2c02c4a846d850a12199484f` |
| Tested Pages preview deployment | `4099d0b1-c044-4dc8-a5f2-f846c74edc7c` |
| Sandbox URL | https://billing-sandbox-1226.gennytracks.pages.dev/ |
| Canonical live origin | https://gennytracks.co.uk |
| Production D1 | `667faee1-bbbb-4909-bd9f-10b3d14be62a` |
| Sandbox D1 | `c4895a06-fc40-48a7-8301-8512502a8dee` |
| Production Stripe account | `acct_1UqvqABwgHPh2fjc` (live) |
| Sandbox Stripe account | `acct_1UqvrOJPesEcI36Q` (not live) |

GitHub compare on 26 Dec, 23:22: candidate is seven commits ahead of
`main`, zero behind. Production D1 read-only inventory shows migrations
0001–0005, zero accounts, zero owners, zero private scenarios and sessions.
Recheck both before any production migration. All five subsequent migrations
are additive (CREATE TABLE/INDEX only), not a reason to skip backup.
This branch pins that tested source, with this release record added only.
No production Cloudflare or database writes have been made by this branch.

## Evidence from the hosted sandbox

- Actual Stripe test card checkouts: Plus £9 monthly and Research Pro £25 monthly.
- Both signed-event flows unlocked access; authenticated real-model paid
  functions passed (Plus swing sweep; Pro cohort); lower tier rejected
  Pro-only access; cancel-at-period-end retained paid-through access; immediate
  cooling-off cancellation returned both accounts to Free and blocked paid
  functions. Stripe billing portal created successfully.
- Sandbox DB has 0001–0010 applied. Verified agreements show initial amounts
  900 and 2500 GBP minor units under `sandbox-rehearsal-v1`. Both subscriptions
  show canceled, two cooling-off requests and one stop-renewal request are
  provider-confirmed. Ten synthetic notice records were made obsolete
  intentionally; no messages went to fictitious accounts.
- Local SQLite integration rehearsal (`node scripts/check-billing-notices.mjs`) passes the exact migrated schema with a stub Email binding, five notice kinds, stale-renewal suppression, recipient allowlist, failed-provider retry, no duplicate resend, mismatched terms-version rejection, closed live gate and foreign keys.
- Remaining rehearsal: real confirmed contact receives contract, cooling-off,
  renewal and exit notices on a controlled sandbox schedule; verify failure
  retry and operator queue. Synthetic rows and mock checks are not proof of
  delivery or renewal. Do not test with live cards or live funds.

## Production catalogue preparation

The agreed tiers are Free, Plus £9/month, Research Pro £25/month and a separately
agreed and manually provisioned educational/commercial organisation licence at
£500/year (no self-service institutional checkout). Not VAT registered;
do not collect or advertise VAT until actual tax treatment is reviewed.
Live Stripe catalogue/portal IDs prepared separately on the same account:

- `STRIPE_PLUS_PRICE_ID=price_1Ur4JMBwgHPh2fjcKmaht6Nx`
- `STRIPE_PRO_PRICE_ID=price_1Ur4JOBwgHPh2fjcw3HgiS6r`
- `STRIPE_INSTITUTIONAL_PRICE_ID=price_1Ur4JQBwgHPh2fjckXYUikPf`
- `STRIPE_PORTAL_CONFIGURATION_ID=bpc_1Ur4JlBwgHPh2fjc2kBKBZsR`

Re-read the actual provider catalog before assigning these. Live key must be a
restricted live key with only Customers, Checkout Sessions, Customer Portal
and Subscriptions write; Charges/Refunds, Invoices, Products and Prices read.
Store it as an encrypted production secret; never copy the test key. Live
webhook should target `https://gennytracks.co.uk/api/billing/webhook`. Register
all event types in `functions/_lib/stripe-billing.js`'s LIFECYCLE_EVENTS
(13), including `invoice.upcoming`. Store its separate signing secret in
production, not preview. Verify Stripe API/version compatibility and
invoice.upcoming lead time before opening sales. Code uses
`2026-12-16.endive` and requires Stripe-hosted terms-of-service consent in live.

## Ordered, reversible release stages

**A — schema and code while sales are closed (needs production approval).**
1. Capture current canonical deployment and a production D1 backup/Time Travel
   restore point. Verify source including current main ancestry, production ID
   and row counts; don't point a CLI at the sandbox by accident.
2. Apply only these checked SQL migrations from the tested source, in order:
   `0006_billing.sql`, `0007_public_signup.sql`,
   `0008_organisations.sql`, `0009_billing_operations.sql`,
   `0010_research_experiments.sql`. Recount prior tables; verify migration
   ledger and foreign-key checks. Do not reset, seed or restore.
3. Prepare separate production private account mailer
   (`services/account-mailer/index.mjs`) and notice worker
   (`services/billing-notices/index.mjs`), no public routes/workers.dev;
   use the verified domain sender with a native EMAIL binding.
   Mailer accepts only internal service-binding requests and explicit live
   recipient allowlist. Bind it as `ACCOUNT_MAILER` to production Pages.
   Notice worker uses production D1, approved terms text/version, operator
   identity, monitored support and sender address; schedule every 10 min.
   **Do not switch on live mode/cron delivery before these details are agreed.**
   Existing sandbox workers remain unchanged:
   `gennytracks-account-mailer-sandbox`, `gennytracks-billing-notices-sandbox`.
4. Do not alter the existing preview environment. Build/deploy the exact
   candidate to the existing production Pages project with billing and
   public signup initially off. Production currently contains only the
   existing rate-limit secret and production D1 binding. Preserve both.
   On production, verify atlas, all datasets and Lab; signed-out and ordinary
   accounts cannot access admin/private routes; `/api/billing/status` is
   disabled and checkout denied. Verify branch deployment before promotion.

**B — account access / operational readiness (still no real purchases).**
5. Set production origin/passkey values to `https://gennytracks.co.uk` and
   RP ID `gennytracks.co.uk` — not the sandbox. Only enable signup with
   `SIGNUP_ENABLED=true`, `SIGNUP_LIVE_ENABLED=true`,
   `SIGNUP_ORIGIN=https://gennytracks.co.uk`, a valid live
   `ACCOUNT_MAILER` and specifically agreed `SIGNUP_LIVE_RECIPIENTS`.
   Owner verified signup uses `OWNER_VERIFIED_SIGNUP_ENABLED=true` and
   encrypted `OWNER_VERIFIED_SIGNUP_EMAIL` for the actual owner only.
   Confirm owner sign-in, account recovery and ability to access operation
   queues. Do not create owner accounts or send actual invitations silently.
6. Install prepared live price IDs, portal configuration, restricted key and
   webhook secret as distinct production bindings. Confirm webhook endpoint
   matches all lifecycle events. Do not reuse any preview IDs. Enable
   `BILLING_MODE=live`, `BILLING_LIVE_ORIGIN=https://gennytracks.co.uk`,
   `BILLING_LIVE_ENABLED=true` only with approval. Keep
   `BILLING_LIVE_SALES_ENABLED=false`. Billing can answer status without
   opening checkout. This avoids a live paywall and keeps Free public service.
7. Approve and publish actual trader identity, service address, support
   contact, privacy/deletion policy, terms and durable agreement text/version;
   review UK subscription cancellation/refunds, notice dates, tax and source
   licences. Set Stripe-hosted terms URL to the approved live document. Freeze
   terms version while outstanding checkout attempts can be completed; before
   changing terms, close new checkout and reconcile/expire outstanding sessions.
   Connect verified delivery and operator response; verify approved recipient
   receives controlled notice in sandbox. Neither an empty recipient queue nor
   successful checkout establishes notice delivery.
   Data attribution is documented, including CC BY/SA/OGL/Open Parliament.
   Frozen Election Lab V1 notes retain CC BY-SA attribution, generated data
   omits unverified prose and portraits. Source scope and applicable commercial
   terms still need review; do not claim no licence restrictions.

**C — first invited paid beta (requires explicit activation).**
8. Only after A and B pass, set `BILLING_OPERATIONS_ENABLED=true`,
   `BILLING_TERMS_READY=true`, `BILLING_NOTICES_READY=true`,
   `BILLING_TERMS_VERSION=<approved version>` and a named
   `BILLING_LIVE_PILOT_EMAILS` allowlist. Final explicit switch is
   `BILLING_LIVE_SALES_ENABLED=true`; never open broader signup or paid
   checkout for the whole public by setting a placeholder allowlist.
9. Check real live status and allowlist without submitting forms or creating
   a real charge. First real customers are a separate operating decision.
   Monitor signed webhook processing, notice queue/retries, cancellation and
   refund review as agreed; manual institutional contracts remain separate.

**Stop/rollback.** Disable `BILLING_LIVE_SALES_ENABLED` first immediately to
halt new sales; preserve subscriptions, paid-through status, portal and webhook
for actual customers. Old pending checkout sessions also need provider-confirmed
expiry if closing sales fully. When no real customer exists, rollback Pages to
`1c9d1a7e-ecb8-4462-b151-f664d3a936eb` if needed; additive schema may stay.
If there are customers, never revert to a build incapable of honoring
their paid access and cancellation rights. Restore production D1 only by a
separately approved recovery plan, not as the normal deployment rollback.

See [full paid-launch runbook](paid-launch-runbook.md) and
[data provenance](data-provenance.md). 

## 27 December — confirmed account and support details (closed release)

- Trader: Nathaniel James trading as Badger Solutions, sole trader; not VAT registered (operator confirmed). No service address has yet been approved; legal publication remains off. Do not infer an address from a personal profile or registration.
- Customer contact: `support@gennytracks.co.uk`; keep the existing authenticated transactional From `verify@mail.gennytracks.co.uk` and set Reply-To to the monitored brand address for account verification, recovery and subscription notices. Do not alter the existing sender domain or publish the forwarding destination.
- The production-closed Worker files carry the support contact and notice operator while retaining zero schedules and disabled delivery. The Pages manifest carries only confirmed public identity/contact values; all other legal documents and terms versions remain required and unpublished.
- Before activation, verify Stripe's public support/receipt display uses the branded support contact (including any operator reply route), with approved seller details and no invented address. A test receipt and all five application notices must be checked using controlled recipients; no live funds. Do not mistake the user's forwarding confirmation for verification of app-generated notice delivery.

Legal documents include noindex in the HTTP response and page metadata. This only asks search engines not to index them, not a privacy guarantee. The approved service address will appear on the legal trader details and durable contract; the notice worker requires it before dispatch in live mode. It remains blank until the chosen address and explicit approval of its disclosure are recorded. Use the approved trader/address fields on Stripe receipts as required.
