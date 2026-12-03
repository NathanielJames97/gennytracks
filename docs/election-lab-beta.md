# Election Lab beta candidate

- **Status:** local beta candidate; no pilot invitations, public release, or payments.
- **Entry point:** open the app's **Election Lab** tab. Shared links use `view=lab` and pin the release, model, assumptions, and selected region; the historical replay also pins its date, source input, archive update date, scope, and method.
- **Working copy:** `C:\Users\User\gennytracks-election-lab-beta`
- **Base:** `origin/main` at `783f38999677df96c8ea3e5f9583ad23533b8622`
- **Initial release commit:** `3b722af` (`feat(election-lab): add frozen data and regional D'Hondt lab`).
- **Historical replay base:** `997305d76e771eceacf8236c9214fd12b9921ec0`.
- **Historical replay commit:** `5dcc5782511f19854567cf5a7f4a5a6737c0e38a` (`feat(election-lab): add dated poll replay`).
- **Original checkout:** `D:\LeccyTrack\gennytracks` remained read-only and untouched. Its baseline HEAD was `e62ac19b5f77b5d3fe1e31ae107949c2feedaabb`.

## Frozen release

Release `gennytracks-election-lab-v1` is stored at
`public/data/lab-releases/v1/`. The manifest identifies source commit,
licenses, local input hashes, release artifact hashes, reconciliation,
caveats, and reuse notes. Candidate rows are preserved; missing values remain
missing.

| Artifact | SHA-256 |
| --- | --- |
| `2024.json` | `0bc75b35c66cfc82c31d90041efaad2fb0a4970759a79fc7cc53513d5299d8e3` |
| `2019-notional-2024.json` | `fa0140caa15a991b9c8330657dd63142583f585a498444841654265f7c8469ae` |
| `2024-boundaries.geojson` | `1c613af0d495c06f13d8469b1c890a461677b616607916674a780e3eebf9b59d` |

2024 has 650 declared seats, 48,224,212 electors, 28,809,340 valid votes,
4,515 candidate vote rows, and 116,253 invalid votes with coverage for all
650 seats. Party vote totals reconcile to valid votes. The 2019 snapshot has
650 notional seats on the same 2024 constituency codes, 47,558,398 electors,
32,014,119 valid votes, and 3,471 party vote rows. It has no candidate names
or invalid-vote coverage; invalid votes remain null. The 650 geometry features
match the 2024 constituency codes.

Sources and reuse:

- [House of Commons Library CBP-10009](https://commonslibrary.parliament.uk/research-briefings/cbp-10009/), Open Parliament Licence v3.0: 2024 declared constituency and candidate results.
- [UK Parliament Election Results](https://electionresults.parliament.uk/) and [the snapshot data repository](https://github.com/ukparliament/psephology-datasette), Open Parliament Licence v3.0: published 2019 notional party totals on 2024 boundaries.
- [Automatic Knowledge 2024 constituencies](https://automatic-knowledge.com/), CC BY 4.0: constituency geometry.

Keep the source links and license attribution with redistributed extracts.
Identify modifications and retain the release ID and artifact hashes. The
manifest is the full provenance and reuse record.

## Model and scope

Model and assumption-set ID: `regional-dhondt-fixed-votes-v1`. The simulator
holds every 2024 constituency candidate vote fixed, groups party votes inside
12 regions (the nine English regions, Wales, Scotland, and Northern Ireland),
and allocates each region its 2024 number of seats. There is no threshold.
Each named independent candidate is a separate one-candidate list; national
headline totals may aggregate their seats. Northern Ireland is a distinct
18-seat region. Exact quotient comparisons use integer cross-multiplication;
an exact tie goes to the en-GB alphabetical display label and then stable list
ID. This tie convention is for reproducibility and teaching.

This is an illustrative counterfactual using fixed votes. It does not model
candidate lists, turnout changes, campaigning, tactical voting, party entry or
exit, transfer, coalition bargaining, compensatory seats, or statutory
threshold rules. The 2019 column is a published notional party-total model on
2024 boundaries, not a declared 2019 result or candidate-level snapshot.

No adjustable threshold or swing controls were added. The local Hull and East
Yorkshire exercise names six seats in the seminar pack; those six are a bounded
teaching subset, not an official region or a separate allocation pool.

## Verification

Completed commands and results in the isolated checkout:

- Baseline `npm ci`: succeeded; 243 packages installed. No new package was
  added for the Lab. npm reported 8 existing audit findings (2 moderate,
  6 high).
- Baseline `npm run build`: passed before implementation.
- Baseline `npm run validate:data`: passed for seven elections, three boundary
  sets, 4,559 seat rows, and 1,438 boundary links.
- Pre-replay baseline at `997305d76e771eceacf8236c9214fd12b9921ec0`: `npm run build`, `npm run validate:data`, and `npm run validate:lab-release` passed. A standalone `npm test -- --reporter=dot --silent=true --maxWorkers=1` passed 24 files, 134 tests, with 1 skipped. The first concurrent run had two 5-second timeouts; the serial rerun passed.
- `npm run validate:lab-release`: passed; 650 declared seats, 650 notional
  seats on the same codes, 650 matching boundaries, and 12 regional
  allocations totalling 650.
- This replay adds no release-data changes or dependencies. Its date-eligibility, 632-seat scoring, sourced CSV, share-pin, and empty-state tests pass in focused files. The app-level Election Lab/story/share replay test passes after adding the archived poll file to the fixture.
- Final `npm run build`: passed after the replay changes; the data builder reconciled its 650-seat published totals and Vite emitted the client bundle. The minified client chunk is 541.41 kB (159.85 kB gzip), above Vite's existing 500 kB advisory threshold.
- Earlier local HTTP check: `/`, the release manifest, the 2024 file, the 2019
  notional file, and the GeoJSON each returned HTTP 200. Parsed counts were
  650, 650, and 650 seats/features.
- `git diff --check`: passed before this checkpoint.

The app provides table alternatives for the Lab's map context, keyboard-focus
styles, and narrow-screen table scrolling. A fresh interactive browser replay,
manual keyboard-only review, screen-reader review, and real-phone visual check
were not performed in this run. The share state was verified by unit and app
component tests. Review those interaction details separately before a pilot.

## Preview and production status

No preview deployment or production mutation was made. A read-only Cloudflare
check showed the existing `gennytracks` Pages project's canonical and latest
production deployment still on `main` commit
`783f38999677df96c8ea3e5f9583ad23533b8622`. Its preview deployment setting is
`all`, and no Access application is configured for `gennytracks.pages.dev`.
An ad hoc Pages deployment could therefore be publicly reachable. It was not
uploaded. The local Vite preview was served for HTTP checks only; its root and
release files responded successfully.

Before an invite-only pilot, establish an identity-gated preview hostname and
approved reviewer allowlist, deploy only the built `dist/` to a preview
environment, then verify anonymous access is denied and recheck that the
production deployment remains on the same commit. Do not use a public GitHub
push as a preview mechanism. The checklist at
[`election-lab-pilot-checklist.md`](election-lab-pilot-checklist.md) is still
preflight; no one has been contacted.

## Files changed

- `public/data/lab-releases/v1/`: immutable release files and manifest;
  `scripts/create-election-lab-release.mjs` and
  `scripts/validate-election-lab-release.mjs`: build and check the release.
- `src/lib/election-lab.mjs` and tests: validated D'Hondt, regional grouping,
  and same-boundary comparison.
- `src/components/ElectionLab.jsx` and `.css`, with component tests: accessible
  tables, regional selection, methods, sources, and release integrity state.
- `src/lib/share.js`, `src/lib/election-lab-export.mjs`, and tests: pinned
  share state, attributed CSV/PNG layouts, and CSV formula protection.
- `src/lib/election-lab-sensitivity.mjs` and tests: A/B regional swing using
  the existing declared-slate method and valid-vote-weighted calibration.
- `src/components/ElectionLab.jsx`, component/App/export tests, `src/lib/polling.js`, and `src/lib/backtest.js`: in-app date cutoff, poll provenance and archive pins, no-change baseline, GB-only scoring, replay CSV, and cutoff/coverage handling.
- `src/App.jsx` and `src/App.test.jsx`: visible simple/advanced entry point,
  lazy release loading, and Lab exports.
- `docs/election-lab-newsroom-walkthrough.md`: dated-poll cutoff steps, scope,
  and source timestamp caveat for newsroom use.
- `README.md` and the seminar, newsroom, pilot, and status documents in `docs/`.

## Guided journeys and swing sensitivity checkpoint (2026-12-03)

The Lab now opens with two entry points that use the frozen v1 results and the
same analysis engine: **Teach a class** and **Build a story**. The class path
turns the 50-minute seminar into six timed in-app tasks, including a five-seat
D’Hondt hand exercise whose answer uses the existing allocator. The newsroom
path turns the copy-desk walkthrough into six in-app steps and a table-first
Hull and East Yorkshire case
with these six seats named explicitly: Kingston upon Hull East; Kingston upon
Hull North and Cottingham; Kingston upon Hull West and Haltemprice; Beverley
and Holderness; Bridlington and The Wolds; and Goole and Pocklington. Its 2019
values are labelled published notional results on 2024 boundaries.

The A/B workspace is labelled as a scenario, not a forecast. Run A uses the
existing declared-slate uniform share-shift method. Run B concentrates the
requested swing in one region and solves a uniform off-focus change against
Run A's *measured*, valid-vote-weighted target-party share. The screen reports
when the share caps or candidate eligibility prevent a match. Great Britain
(632 seats, Northern Ireland excluded) and Northern Ireland (18 seats only)
are separate scopes. The default Labour +4.0 pp GB example puts +8.0 pp in
Yorkshire and The Humber and balances with +3.7 pp outside it when displayed
to one decimal; the higher precision is retained only in the replay pin. The
measured aggregate difference is below 1e-12 pp. The changed-winner table reports
candidate-level margins in percentage points and has sortable columns. No
fractional scenario vote totals are presented as forecast counts.

Share URLs include the frozen release, base and sensitivity model versions,
run A inputs, run B focus and balancing inputs, and the stated assumptions.
The existing CSV export includes one sourced sensitivity row per included
seat with run methods, outcomes, margins, release artifact hashes, and source
URLs. The map remains secondary to the accessible tables; the guide, controls,
and table affordances have keyboard focus states and narrow-screen layouts.

Verification for this checkpoint:

- `npm test -- --run src/lib/election-lab-sensitivity.test.js
  src/components/ElectionLab.test.jsx src/App.test.jsx
  src/lib/election-lab-export.test.js src/lib/share.test.js`: passed, 5 files,
  38 tests. The App test completes both in-app journeys, checks the six named
  constituencies, opens the A/B table, clicks CSV export, and reloads the App
  from the serialized URL to verify replayed steps and tables.
- Mathematical cases cover the real 632-seat GB aggregate, 18-seat NI-only
  identity, negative swing, absent target candidates, zero valid votes, and a
  deliberately unmatchable capped swing. CSV tests verify full-width rows,
  release hashes, source links, both run configurations, and scenario labels.
- A fresh interactive browser replay, screen-reader review, and physical phone
  testing are not verified in this environment. No preview was deployed and
  no lecturer/newsroom pilot participants were invited.
- No new dependencies or release-data changes. The previous two local commits
  remain unchanged. This source checkpoint is recorded in a local feature
  commit; it is not deployed or pushed.

## Historical poll replay checkpoint (2026-12-03)

The Lab adds a date-level **historical poll replay**, labelled as a research
exercise rather than a forecast. It uses only the frozen
`2019-notional-2024` baseline on 2024 boundaries, the archived
`ipsos-2024-final` Great Britain voting-intention poll, and the separately
held-out declared 2024 result for scoring. The two run rows are the unchanged
2019-notional vote-share baseline and the existing uniform local
percentage-point poll-to-seat method. Seat and local-party-share errors are
scored for GB's 632 matched constituencies only; Northern Ireland's 18 seats
are excluded.

The poll record's fieldwork dates are 1–3 July 2024. The [Ipsos source page](https://www.ipsos.com/en-uk/labour-holds-18-point-lead-over-conservatives-final-ipsos-election-poll)
is dated 4 July 2024 and reports those fieldwork dates, but it provides no
publication time or archived first-public timestamp. Thus 4 July is a
source-page date cutoff only; it does not prove the poll was public before
polling closed or before election-night results began to appear. The app
excludes it at a 3 July cutoff even though interviews had ended, and admits it
at a 4 July date cutoff. It makes no intraday or forecast claim.

The UI shows eligible poll shares only for an admitted input, states when
there is no eligible data or coverage, and never zero-fills a missing input.
The source's 101% rounded total and combined SNP/Plaid Cymru category are
disclosed; the existing poll mapper normalises the shares and splits the
combined category using baseline shares. The share pin records the cutoff,
GB scope, exact poll input snapshot, poll archive update date, allocation
method, replay version, and frozen release/model/assumption identifiers.
The sourced CSV carries poll and archive attribution/license fields, source
URL, fieldwork/publication dates, both run scores, and party seat errors.

Replay verification: the cutoff and no-data cases pass in polling/component
tests; the frozen release yields 632 matched GB seats for both runs; the App
journey enters the replay from **Build a story**, continues to sensitivity,
and preserves the replay pins in the serialized share state. The final Vite
build passes. No data release, dependency, production deployment, public
hosting, original checkout, or GitHub repository was changed. A fresh browser
replay, lecturer review, newsroom review, and phone-size manual check remain
unverified.

## Next action

Continue locally with `npm start -- --host 127.0.0.1` from this checkout for
lecturer and newsroom review; then test the two journeys and a copied link in
a fresh phone-sized browser. No preview hosting or deployment is part of this
checkpoint. Human lecturer and newsroom review remains separate from this
code candidate.
