# Paid beta implementation and release controls

Production is currently the free atlas. Sandbox and production use separate
Pages configuration, D1 databases, Stripe accounts/price IDs, mail bindings and
Webhook signing secrets. Never copy a sandbox value into production.

## Candidate (December 26, 2026)
- Four plan tiers: free; Plus £9/month; Research Pro £25/month; organisation
  £500/year by separately agreed named-seat contract. No institutional
  self-service checkout.
- Signup and owner bootstrap use a verified email, time-limited one-use token,
  password and a recovery code shown once. Only the configured verified email
  can claim a new empty site's owner role; subsequent signups are ordinary.
- Production feature gates: exact canonical origin, explicit live mode, restricted
  live Stripe key, distinct price IDs, webhook signing secret, portal config,
  separately enabled customer allowlist, and separately gated terms/notices.
  Closing new sales does not disable existing paid access, webhook or portal.
- Initial production signup/checkout is limited to explicitly invited customers
  reviewed for UK tax/contract scope. Free public atlas continues to work.
- Billing operations: durable subscription agreement records, contract and
  initial cooling-off notices, actual upcoming invoice reminders, online
  stop-renewal and statutory cancellation requests, provider confirmation,
  manual refund review and operator queue. Notice worker is separate and
  private; retry failures remain visible to operator.
- Paid research: real-data, release-pinned swing sweeps and custom cohorts;
  private saved inputs and compact server-generated reports; named shared
  workspace and immutable versions. Old Election Lab V1 remains unchanged.
- Product route (?view=product) and plans show actual evidence and availability.

## Sandbox rollout checklist
1. Existing approved preview branch only; production unchanged.
2. Add migrations 0009 and 0010 to isolated sandbox D1; record both.
3. Set preview-only OWNER_VERIFIED_SIGNUP_ENABLED, OWNER_VERIFIED_SIGNUP_EMAIL,
   BILLING_OPERATIONS_ENABLED, BILLING_TERMS_VERSION. Existing sandbox
   signup recipient allowlist remains. Configure the private scheduled notice
   Worker with sandbox mail allowlist and a test-only agreement text; no live mail.
4. Stripe webhook event list includes invoice.upcoming; configure reminder lead
   time in sandbox and test using sandbox checkout + renewal simulation;
   in particular confirm cancellation, recovery, retry, durable notices and
   separate cooling-off request processing. Sandbox restricted key must support
   subscription cancellation/update in addition to original read-only access.
5. Confirm hosted status, product/Atlas, role guards, saved experiments and test
   Stripe flow. Never test with live cards, real funds or production DB.

## Before authorising commercial production
- Confirm actual trader legal/trading name, business/service address, monitored
  support contact, privacy information, data retention/deletion and terms. No
  fictional company/address or public disclosure of private home address.
- Regulatory review for UK consumer online subscription regime from 1 January
  2027. Draft and approve full durable agreement text/version, confirmation,
  cooling-off/refunds, renewal dates/prices and reminder window; test notices
  under real provider conditions. Confirm invoice.upcoming is configured with
  the advertised lead time. Review how scheduled price changes/proration are
  explained. Support manual refunds within statutory deadlines; operator must
  reconcile returned transactions in Stripe. No legal compliance claim solely
  from mock tests. Review tax/scope before public self-service registration.
- Production D1 migrations 0006–0010 are additive but must be authorised and
  verified before paid feature activation. Production has no accounts at the
  time of the 15:53 read check; recheck before any migration.
- Production mailer private binding, sender/failures, approved recipient scope;
  restrict legitimate sending, prove account confirmation/password reset.
- Dedicated live Stripe restricted key, product/price/portal/webhook IDs and
  notice worker permissions. Verify actual account and account namespace; not
  LocalDates. Use the live payment setup only after owner approval.
- Set BILLING_MODE=live, BILLING_LIVE_ORIGIN=https://gennytracks.co.uk and
  BILLING_LIVE_ENABLED=true after prepared. BILLING_LIVE_SALES_ENABLED,
  BILLING_TERMS_READY, BILLING_NOTICES_READY, BILLING_OPERATIONS_ENABLED and
  BILLING_TERMS_VERSION intentionally separate. First invited customers require
  BILLING_LIVE_PILOT_EMAILS. Signup similarly uses SIGNUP_LIVE_ENABLED,
  SIGNUP_LIVE_RECIPIENTS and canonical-origin private mailer.
- Rollback: turn off BILLING_LIVE_SALES_ENABLED to stop new sales while leaving
  the existing customer management and entitlement path on. Revert Pages
  deployment only if no live customer would lose required capabilities; if
  customers exist, first establish a compatible operational fallback.

## Verification
Run npm run build, validate:data, validate:lab-release, validate:research-release,
npm test, scripts/check-billing-research.mjs, scripts/check-organisations.mjs,
scripts/check-saved-experiments.mjs. Focus on actual hosted flows. The test-mode
card payment and webhook run remains pending until the restricted test key is
configured. No real billing has been enabled.
