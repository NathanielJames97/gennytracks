# Public Election Lab candidate

This branch is a public-only candidate based on verified production `main`
`45ad805d4322f2eb2740d4fecb36ef794d914541`. Its rollback reference is the
current successful Cloudflare Pages deployment
`6dd25811-0240-497f-b606-6a4ae0c98c70` for project `gennytracks`.

The candidate carries the already-tested phone-first Lab and Compare/newsroom
journeys, plus release-pinned Discovery, its 2024 challenge and local replay,
the guided Hull and East Yorkshire example, non-Yorkshire regional options,
cited exports, and release/version metadata in replay links. Hull is a worked
example; users can choose any supported seat or region. The 2019 notional
results remain distinct from declared 2024 results.

The branch deliberately excludes the mixed checkpoint's unfinished private
access code: no `functions/`, `migrations/`, account/admin/private-scenario
components, private scenario helper, or `jose` dependency is included. It has
no Google/D1 setup or Stripe/payment behavior. Public results, Lab scenarios,
and exports remain open.

## Build and test evidence

- The exact configured Pages command, `npm run build`, passed in this isolated
  worktree. It regenerated and validated all 650 constituency rows, the data
  contract (7 elections, 3 boundary sets and 1,438 links), froze 28 inputs into
  release `gtr-89c968346ab689ff5f0f`, and built the Vite app. The bundle is
  586.93 kB minified (171.78 kB gzip); Vite reports its 500 kB chunk advisory.
- The first exact build exposed Windows CRLF differences when comparing an
  existing immutable release file. The comparison now normalizes line endings;
  its regression test passed, and the retried full build passed.
- `npx vitest run scripts/research-release-lib.test.js src/App.test.jsx -t
  "CRLF line endings|opens a release-pinned real-data Discovery round"` passed
  2 tests. The app test covers challenge replay, named seat navigation, the
  Hull evidence, a non-Yorkshire regional option, cited CSV/story export,
  Compare and Lab routing.
- `node scripts/validate-research-release.mjs` verified 28 files and the
  release content hash.
- No real browser provider or Playwright/Puppeteer install was available in
  this session. No physical phone, viewport overflow, visual, or keyboard pass
  is claimed.

## Short phone playtest

Run `npm run preview -- --host 0.0.0.0`; open the preview on a phone on the same
network at `http://<computer-LAN-IP>:4173/`, or use a browser viewport at
360 × 640 and 393 × 852.

1. Home → **Discover election data**. Answer and reveal the source. Open a
   contender as a seat, return, and reopen the pinned challenge link.
2. In the Hull trail, predict and reveal the six-seat 2019-notional to 2024
   comparison. Continue to a non-Yorkshire example, open a named seat, then
   use Compare or Lab.
3. Export cited results and reopen the replay link. Confirm the release pin,
   source and licence remain visible.
4. Check that the page itself does not scroll horizontally, tables scroll
   within their containers, and the controls are usable by keyboard.

The candidate is local only. Do not push or deploy this branch without a
separate release decision.
