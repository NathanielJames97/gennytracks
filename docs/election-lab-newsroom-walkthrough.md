# Election Lab: newsroom walkthrough

This short walkthrough helps a reporter check a result, explain the model, and
export a reproducible table. The Lab is an educational counterfactual. Its
regional D'Hondt column is not an observed election result.

## Walkthrough

1. Open the **Election Lab** entry from the app's view navigation. The Lab pins
   the frozen release, model, assumption set, and 2024 boundary set in the URL.
2. Start with the national table. Keep the labels “2024 declared FPTP” and
   “fixed-vote regional list D'Hondt” attached to any copied figures.
3. Select a region and use the adjacent accessible table to confirm the
   allocation. Northern Ireland appears as a separate region with 18 seats.
4. Use the 2019-to-2024 table only as a same-boundary comparison. Label the
   2019 column “published notional on 2024 boundaries”; it is not a declared
   2019 result.
5. For a saved view, copy the page URL. Its Lab state contains the release ID,
   model version, assumption-set ID, and selected region; it does not store
   modified vote totals or user accounts.
6. Choose **Export Lab CSV** for the numeric rows or **Export Lab PNG** for a
   citation-ready snapshot. Keep the exported metadata columns and source lines
   with the figures when republishing.
7. Open **Historical poll replay**. Set the cutoff to 3 July: the Ipsos
   interviews had ended, but its source page is dated 4 July, so the poll is
   excluded. At a 4 July date cutoff, compare the poll-mapped GB run with the
   unchanged 2019-notional baseline; 2024 declared results are held out for
   scoring and are not poll inputs. Keep the scope to 632 GB seats.
8. Retain the source-published date and fieldwork end date with the replay.
   Ipsos does not give a time-of-day or first-public archive timestamp; this is
   a date-level retrospective exercise, not evidence that the poll was public
   before polls closed and not a forecast. Use **Download sourced replay CSV**
   to preserve method, archive version, release pins, attribution, and party
   seat errors.

## Copy desk checklist

- State that the model keeps 2024 constituency votes fixed and aggregates
  them into the nine English regions, Wales, Scotland, and Northern Ireland.
- Describe the result as a D'Hondt counterfactual and make clear it was not
  observed in an election.
- Say there is no threshold; each recorded party list is eligible.
- Explain that each independent candidate is a separate one-candidate list.
  Unrelated independent votes are not combined for regional allocation.
- Keep unavailable values blank/null. Never convert missing into zero.
- Retain release `gennytracks-election-lab-v1`, model
  `regional-dhondt-fixed-votes-v1`, artifact SHA-256 values, and source
  attribution from the CSV/PNG.
- Keep the Ipsos replay labelled as GB only and as retrospective. The page date
  is 4 July 2024, the interviews ran 1-3 July, and no publication time is
  recorded. Do not imply an intraday cutoff or ex-ante forecast.

## Sources and scope

The data note and frozen manifest list source URLs, licenses, source-input
hashes, release artifact hashes, vote coverage, caveats, and reuse notes. The
2024 declared results are from the House of Commons Library CBP-10009 under the
Open Parliament Licence v3.0. The 2019 notional snapshot is from UK Parliament
Election Results under the same license. Boundary geometry is from Automatic
Knowledge under CC BY 4.0. The historical replay uses one archived Ipsos GB
voting-intention poll (not an MRP) from the dated poll archive; it does not
fetch live polling data or update election results.
