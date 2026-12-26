# GennyTracks research workspace

## Starting point and plan

Local branch `codex/gennytracks-research-overhaul` was assessed against `570153c5715e549acf9dea74983e0c0d53d4bff1` and brought up to GitHub main `e18f0db17b0034d7a0f39d318e6332a22800c482` on 26 December 2026. On 25 December 2026 the production JavaScript, CSS and data release pointer matched the files produced by a clean local build byte for byte. The release is `gtr-2b7311539a11b520d741`. The daily polling review queue is separate from the published archive.

| Observed in the starting build | Change | Acceptance check |
| --- | --- | --- |
| Tabs cut off on a desktop and small screens. Discovery content overlaps in the sidebar. | Replace the two navigation modes. Give each analysis a suitable canvas. | Find the same tools at 360 and 1440 pixels. Exercise each with keyboard and touch. |
| Searching for Hull also matches Solihull. Count, map and CSV disagree. | Give the map, table, summary and export one filtered set. Match words, codes and named candidates. | Check the three Hull seats by ID. Combine a region, party and threshold, reopen a link, check row order and count. |
| Party totals hide declared candidate names. A partial archive failure can look like endless loading. | Put the result and candidate evidence first. Give replay errors an explicit remedy. | Open a losing candidate, inspect their votes, then test a grouped result and a missing release. |
| The comparison workflow buries controls. Teaching, modelling and accounts compete with a map. | Support a selection of places, evidence packs, coherent tool pages and a searchable source trail. | Build a two-place brief. Test both compatible and incompatible years. Replay a class exercise. |
| Private saves live in separate tools. Public results must remain accessible. | Make work easy to find and its access level explicit. Preserve server-side permission checks. | Open, update and remove a saved investigation. Check that a revoked account cannot retrieve it and private notes stay out of URLs. |

## Direction contract

**Thesis** A parliamentary result and a geographic map are two views of the same selection. Filtering one must visibly change the other.

**Visual language** Use ink on paper, soft blue water, compact Public Sans figures, fine rules, a dark action colour and distinct political colours. The feature graphic is a countable parliamentary seating diagram.

**Story** Begin with a result, find a place, inspect its evidence and carry a selection into a reproducible comparison.

**First viewport** The masthead and search tools span the screen. A white results column holds the election, the seats and the party numbers. The remaining space is a working map with direct access to a table. On phones the map and results stack.

## Local release checks, 26 December 2026

The research overhaul uses the release above. All application code, assets,
browser helpers and saved-state changes travel together in this change.
For deployment identifiers and preview outcomes see the associated pull request.

- **Source and build** — Node 24.22.3, `npm ci`, `npm run build`, `npm test`
  (199 passed across 36 files). The three validation commands in the README
  passed for seven datasets, three geographies, 4,559 result rows, 1,438
  overlap links, the frozen lab and the research archive. The zero-change
  scenario test reads the generated results and checks all 650 seats.
- **Public browser** — `npm run test:browser` in Chromium on `/` and
  `/gennytracks/`. Search Hull, narrow three matches to two, export the
  right IDs, inspect the ballot, replay the selection, compare London and
  export both matched and incompatible years. Saved briefing text reopened
  and the download excluded the private annotation. Checked mobile reflow.
- **Private browser** — the same command exercised disposable local accounts,
  Pages handlers and SQLite. It checked invitation without a grant, grant,
  private save, redacted URL and browser storage, retrieval, edit, copy,
  deletion, sign out, password sign-in and revocation. Public results stayed
  accessible. No production accounts were created or changed by this check.
- **Further inspection** — compared uniform and calibrated scenarios,
  verified the D’Hondt allocation trace, replayed a teaching activity and
  checked census and polling coverage. Keyboard, touch-sized layouts and
  automated accessibility scans supplement manual review. They cannot
  establish conformance for every device or assistive technology.

Start with `npm start` at http://localhost:5173/ or use `npm run preview`
after building. The browser runners close their temporary servers. The
production entry point is https://gennytracks.pages.dev/. See the
[pilot plan](moonshot-roadmap.md#licensed-pilot) for outstanding decisions
on data rights, privacy, team access and the commercial trial.
