# Research workspace checkpoint

## Candidate and implemented journeys

Development branch `codex/gennytracks-product-development` starts at `a7b5943434f291d604309ed5e9b831a5219c7f57`, the phone-first Election Lab change descended from live source `63aca2cf35ea9ac4759dbe403a7867a76f7491ac`. This candidate is local only; it has not been deployed or pushed.

- **Explore:** the existing overview/map, seat search/list, seat history, polling, census and election selector remain the entry points. Existing share-query state continues to select an election and seat.
- **Compare:** the existing same-boundary contract still gates seat-level comparisons. On compatible elections, search for two to five matched constituencies and see baseline/selected winners, reported margins and turnout in a captioned table. Missing source values display as “Not reported.”
- **Lab → Compare:** a visible “Compare this constituency” control on the mobile scenario result rows, and an “Add … to Compare” control on each named Hull case row, opens the same Compare workspace with that seat selected. The Lab continues to label scenarios as scenarios, not forecasts.
- **Newsroom:** add a reporting question, chart caption and chart alternative text. Download a Markdown pack containing the selected place rows, election type, boundary labels, source links, licence/attribution when present, caveats, linked poll fieldwork and publication dates, polling-archive freshness/methodology, and a replay URL. Download selected-place CSV; existing comparison CSV/PNG remain available. The story table is the accessible alternative to the map/chart.
- **Replay:** compare election IDs, selected constituency IDs and existing filters are preserved in the URL. The current global manifest reports schema and update date but does not publish an immutable result-file hash. The Markdown export says so plainly; a later deployment could change values behind the same link.

## Not wired or not verified

- No private newsroom projects or drafts, deliberate read-only share links, account/admin UI, entitlement workflow, or correction queue is enabled in this checkout. The protected server work exists only on a divergent older candidate and has not been ported or verified against this source. Do not call browser-held text a private draft.
- Google/OAuth owner identity, D1 binding/migration, and production auth setup are not configured here. No secrets, database settings, Stripe or production configuration were touched.
- The Compare story path has no immutable deployment-wide data release ID/content hash yet. Replay links pin interface state, not historic dataset files.
- No live browser/device pass, screen-reader pass, newsroom/lecturer trial, or production deployment has been performed in this checkpoint.

## Automated evidence

- Focused tests: `npm test -- --run src/lib/share.test.js src/lib/research-workspace.test.js src/components/ComparePanel.test.jsx` — 3 files, 17 tests passed.
- App journey: `npm test -- --run src/App.test.jsx -t "drills a Lab scenario seat into Compare"` — 1 real-data integration test passed. It uses the committed 2024/Lab data, drills a changed scenario seat into Compare, adds a second place, reloads the resulting URL, and checks both places are restored.
- Lab regression: `npm test -- --run src/components/ElectionLab.test.jsx -t "keyboard navigation|phone studio" --testTimeout=15000` — 2 passed, 6 skipped. Coverage checks the real +4/+6 outcome, new row actions and keyboard access through the regional control.
- Frontend build: `npx vite build` — passed; 90 modules transformed, 560.37 kB minified JS. Vite emitted its existing >500 kB chunk-size advisory. No data-generation or data-validation command was rerun because the patch does not change datasets.

## Manual playtest for Nate

Start from this checkout with `npm start`, then open `http://localhost:5173/`. Use current 2024 election data.

### Phone — 360 × 800 and 393 × 852

1. From Map, open **Seats**, search `Kingston upon Hull West and Haltemprice`, and open the seat. Return to **Compare**; choose **2024** against **2019 notional – 2024 boundaries**. Confirm the boundary-matched note and the notional-result caveat. If Simple mode is active, choose **Compare places and build a sourced story** to reveal the controls.
2. In the story workspace, search and add **Kingston upon Hull East**, **Kingston upon Hull North and Cottingham**, **Kingston upon Hull West and Haltemprice**, **Beverley and Holderness**, and **Bridlington and The Wolds** (any two to five). The sixth seat is **Goole and Pocklington**; confirm five is the workspace cap, while the complete six-seat teaching case remains in the Lab.
3. Enter a question, caption and alternative text. Export the sourced Markdown pack and selected-place CSV. Check the table order, candidate names where available, winning-party votes and valid-vote denominators, source/licence notes, dated poll references, explicit missing-data text and replay URL.
4. Copy the comparison link, open it in a fresh tab, and confirm the same elections and selected places return. Use keyboard Tab/Shift+Tab through the place search, Add/Remove controls, text fields and exports; focus must stay visible.
5. Open **Election Lab**, load a Yorkshire example, adjust Labour from **+4.0** to **+6.0 pp**, and confirm the result summary changes. Use **Compare this constituency** from a real changed-seat row and add a second place. Check the URL retains both places.
6. Check the whole page does not scroll horizontally. Long comparison/story tables may scroll inside their own bounded table container. Confirm controls and the accessible table alternative remain reachable on both widths.

### Desktop — 1280 × 800 and 1440 × 900

1. Repeat the Compare story and Lab drillback once with the map visible. Confirm the map/list selection and the story table refer to the same seats.
2. Export the existing comparison PNG and CSV, then the selected-place CSV and Markdown pack. Verify source labels, notional caveat, filters and place order.
3. Smoke the existing atlas: change election, use a regional/party filter, open a seat, switch to history, return to map/list, open census, and reload an old query share URL.

Record pass/fail and browser/device. Automated jsdom coverage is not a substitute for these manual checks.

## Ranked follow-on work

1. **Freeze general election data releases:** hash every result/summary/geometry/source manifest, publish a release ID, and make share links verify or identify the exact compatible release. Keep notional and declared result types distinct.
2. **Port private research safely:** review the older access candidate against this branch; wire account-scoped drafts, explicit read-only shares, owner admin/audit and corrections only after Google owner-subject and D1 migration/binding are safely configured and denied/allowed/revoked paths pass.
3. **Run lecturer/newsroom user tests:** observe the existing 50-minute teaching path and newsroom case, then change the workflow only from recorded usability evidence.
4. **Improve evidence traceability:** link source rows/corrections and comparability decisions at dataset level; retain the existing polling split between fieldwork and first publication, GB/UK geography, and voting-intention versus MRP.
5. **Extend census context only after geography and licence review:** preserve 2021 England/Wales/NI versus 2022 Scotland vintages, and defer ward-scale data and paid subscriptions until approved.
