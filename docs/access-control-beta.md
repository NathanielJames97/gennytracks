# Election Lab access and owner administration

> **Current candidate status:** local branch `codex/gennytracks-full-release-local`,
> based on public candidate `a8f3da19448d0ac57271e78c47f57251bff746db`.
> Access, admin and private scenario screens are wired into `src/App.jsx` at
> `/?view=access` and `/?view=admin`; the Lab includes an entitled private-save
> area. This branch is unpublished. Production, GitHub main, OAuth settings,
> production D1, and billing were not changed. Keep this as an unconfigured
> local candidate until owner setup and a protected runtime test are complete.

The public atlas, election results, Lab scenarios, share links, exports,
Discovery and Compare remain open. Self-service purchase is marked **Coming
soon** and disabled; the app makes no checkout or payment request. Invited
accounts can sign in and an owner can grant manual, expiring pilot access.

## What the candidate adds

- Google OpenID Connect sign-in using authorization code, state, nonce, and
  PKCE. The server verifies the Google ID-token signature, issuer, audience,
  expiry, nonce, and verified-email claim with Google's published signing keys.
- Eight-hour opaque sessions stored as SHA-256 hashes in D1. The browser cookie
  is HttpOnly, SameSite=Lax, scoped to /, and Secure on HTTPS. Logout revokes
  the server session.
- A private owner account screen with search by name/email, manual pilot grant
  or revoke, expiry, source, and a recent server-side audit list. The list is
  capped at 100 accounts and the audit view at 30 changes. It never shows
  passwords, session tokens, or payment details.
- A useful pilot workflow: entitled users can save, list, reopen, and delete
  named Election Lab or scenario states in their own account. Every list,
  create, and delete request checks the authenticated subject and current grant
  on the server. The database query scopes records to that subject; the owner
  admin cannot read saved scenario contents.
- Private saved data is excluded from the public URL and share actions while
  opened from the private library. Public scenarios remain shareable as before.
  A record is limited to 16 KB of state; each account can keep 50 records.
- Expiring manual grants (from one minute to one year) and append-only grant /
  revoke audit records. Expired grants are rejected by the API even if their
  database row still has status **active**.

No role is assigned by email, by first registration, or by client-side state.
Admin authorization compares the authenticated Google **sub** to the exact
**OWNER_GOOGLE_SUB** server setting on every admin request. If that setting is
missing, admin requests fail closed. The Access page exposes only the current
signed-in account's own verified subject, so the owner can configure it without
an email-based promotion endpoint.

## Owner and environment setup before any live test

No Google credential or OAuth console change was made in this work. The app
requires these Cloudflare Pages runtime values and binding for the environment
where it runs:

1. Bind a separate test/preview D1 database as **DB** and apply
   [migrations/0001_access.sql](../migrations/0001_access.sql) and
   [migrations/0002_private_scenarios.sql](../migrations/0002_private_scenarios.sql).
   Do not point an untested candidate at production D1.
2. Set **GOOGLE_CLIENT_ID** and **GOOGLE_CLIENT_SECRET** as server-side Pages
   variables/secrets. The OAuth web client must allow the exact redirect URI
   `https://<chosen-host>/api/auth/callback`; do not put the secret in Git or
   the browser bundle.
3. Initially leave **OWNER_GOOGLE_SUB** unset. Nate must sign in with the
   intended Google account, then copy the verified subject shown under
   **Access > Owner setup identity** and set that exact subject as
   **OWNER_GOOGLE_SUB** in the same environment. Reload and verify the owner
   admin link. Do not bootstrap by email, first registration, or a user-entered
   role.
4. Exercise signed-out and ordinary-member denial; then use a separate test
   account to grant, save/reopen, and revoke. Confirm the next private API
   request fails after revocation. Keep the test account and D1 isolated.

For the existing production host, the future Google redirect URI would be
`https://gennytracks.pages.dev/api/auth/callback`; it is not registered or
enabled by this candidate. The latest read-only production check in the parent
thread found no production D1 binding or Google auth values and a deployment
that did not run Pages Functions. The preview D1 **gennytracks-lab-preview** was
previously provisioned, but migration state and the protected hosting target
must be verified before using it. This branch has not been deployed anywhere.
The existing Git-connected Pages project publishes `main`; keep this branch
unpublished until the account configuration, protected test, and release scope
are separately approved.

## Security and access behavior

- GET /api/auth/me returns the current account and its own entitlement summary.
  Anonymous callers receive authenticated=false.
- GET /api/admin/accounts?q=... is owner only; the server checks the owner
  subject before querying account data.
- POST /api/admin/entitlements is owner only, same-origin JSON, size bounded,
  and validates account and expiry. Grant/revoke and audit writes use D1 batches.
- GET and POST /api/private/scenarios require a valid, unrevoked session and an
  active, unexpired pilot_lab grant. List and create are always scoped to the
  current subject.
- DELETE /api/private/scenarios/<id> checks the same session and grant, then
  deletes only where both the ID and current subject match. A guessed ID cannot
  expose or delete another account's record.
- No CORS access is enabled. Admin and private-scenario mutations reject
  missing or cross-origin Origin headers. SQL values use bound parameters.
- Static content in public/ and the existing Lab remains public. Any future
  paid/private result must be served by an endpoint that checks entitlement;
  hiding a public asset behind a UI message does not protect it.
- Stripe, checkout, webhooks, billing, and payment data are not implemented or
  called.

## Local verification and release state

The account tab is available from the app navigation, with direct routes
`/?view=access` and `/?view=admin`. `AccessPortal` is mounted in the app;
`AdminPortal` is reachable only after `/api/auth/me` reports the configured
owner subject. Admin list/grant/revoke endpoints independently check that
subject. The Lab mounts `PrivateScenarioLibrary` below the public workflow.
Opening/saving a private Lab run omits its Lab, scenario, swing, and projection
inputs from the public replay URL; the user can start a fresh public Lab run.
This saves named scenario state with a release pin, not an immutable newsroom
study snapshot.

Checks run in this worktree:

- `npm exec -- vitest run --configLoader runner functions/_lib/access.test.js
  functions/_lib/sqlite-persistence.test.js src/components/AccessPortal.test.jsx
  src/lib/private-scenario.test.js` — 4 files, 15 tests passed. Includes
  signed-out and non-owner admin denial, an isolated SQLite migration/session,
  owner grant and revoke, audit persistence, and denial on the next protected
  request after revocation.
- `npm exec -- vitest run --configLoader runner src/App.test.jsx -t
  "opens the account route|saves a private Lab scenario|starts with a focused
  simple app"` — 3 selected app tests passed. It enters Account from the app,
  reaches owner admin with a mocked verified owner response, saves a private
  Lab state and checks the public URL no longer contains its state, and keeps
  the existing atlas navigation path.
- The existing release-pinned Discovery replay App test passed in a separate
  focused run. It uses the real frozen public data files in this worktree.
- `npm exec -- vite build --configLoader runner` — passed, 98 modules
  transformed. Vite reported the existing main JavaScript chunk is 604.67 kB
  minified; it emitted only the usual chunk-size advisory.

The test worktree reused the already-generated 30-file public data tree from
the exact same public candidate commit; `npm run build:data`, the Pages
`npm run build` pipeline, and the full suite were not rerun. The successful
Vite build does not package or execute Cloudflare Pages Functions. Real Google
sign-in, actual D1 requests, owner bootstrap, the Pages runtime, and browser
accessibility/layout are not verified. No production, OAuth, Cloudflare, GitHub,
payment, or deployment change was made.

## Rollback

The candidate is not deployed. If a future preview fails, disable it by
removing its preview-specific OAuth settings and D1 binding or by restoring the
previous successful Pages preview. If a later approved release reaches
production, use the Pages deployment history to roll back to the previous
successful production deployment. The two migrations are additive; keep the D1
database and audit rows during code rollback. Unsetting **OWNER_GOOGLE_SUB**
fails closed for admin access. Do not drop access tables or saved rows as part
of a code rollback.
