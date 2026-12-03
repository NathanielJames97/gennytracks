# Election Lab beta candidate

- **Status:** local beta candidate; no pilot invitations, public release, or payments.
- **Entry point:** open the app's **Election Lab** tab. Shared links use `view=lab` and pin the release, model, assumptions, and selected region.
- **Working copy:** `C:\Users\User\gennytracks-election-lab-beta`
- **Base:** `origin/main` at `783f38999677df96c8ea3e5f9583ad23533b8622`
- **Feature commit:** `3b722af` (`feat(election-lab): add frozen data and regional D'Hondt lab`).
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
- Baseline `npm test`: 20 files passed, 107 passed, 1 skipped.
- `npm run validate:lab-release`: passed; 650 declared seats, 650 notional
  seats on the same codes, 650 matching boundaries, and 12 regional
  allocations totalling 650.
- `npm test -- src/lib/election-lab.test.js src/lib/election-lab-export.test.js src/components/ElectionLab.test.jsx src/App.test.jsx src/lib/share.test.js`: passed, 5 files and 40 tests. This includes worked allocations, invalid and tie cases, independent and NI rules, exports, release pins, the Lab entry point, and existing app smoke paths.
- `npm run build`: passed after implementation; the data builder reconciled
  its 650-seat published totals and Vite emitted the client bundle.
- Local HTTP check: `/`, the release manifest, the 2024 file, the 2019
  notional file, and the GeoJSON each returned HTTP 200. Parsed counts were
  650, 650, and 650 seats/features.
- `git diff --check`: passed.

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
- `src/App.jsx` and `src/App.test.jsx`: visible simple/advanced entry point,
  lazy release loading, and Lab exports.
- `README.md` and the seminar, newsroom, pilot, and status documents in `docs/`.

## Next action

Continue locally with `npm start -- --host 127.0.0.1` from this checkout for
lecturer and newsroom review. Before inviting anyone or publishing a preview,
configure and verify an Access-protected beta hostname, then test anonymous
denial and unchanged production. Human lecturer and newsroom review remains
separate from this code candidate.
