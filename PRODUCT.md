# GennyTracks

<!-- impeccable:product-schema 1 -->

## Platform

Web. A public election atlas with optional account services on Cloudflare Pages. Public results must work at a domain root and under a project path without a database.

## Users

The intended audience mixes researchers and newsrooms, public affairs teams and educators. Their common task is to investigate a place or a set of constituencies, test a comparison and explain what the underlying records support.

## Product purpose

Turn published UK general election data into a research and exploration tool. A reader should be able to find a candidate, see the surrounding result, check the boundary and cite it. A team should be able to return to its work. A teacher should be able to reproduce an exercise without exposing private notes.

## Operating context

The atlas covers seven datasets from 2001 to 2024. The results, geography, census coverage, polling snapshot and model assumptions have different dates and sources. Shared analyses and exports need enough context to distinguish these. Work from the manifest and archived releases. See the README for operating instructions and the research workspace playtest for the journeys.

## Constraints

- Preserve reported values, missing values, candidate identity and distinct party groups. Use the 2019 notional dataset for a seat comparison on 2024 geography. Population overlap only connects places.
- Keep scenarios, declared results, grouped totals, notional estimates and poll observations distinct. Show the date and geography of evidence. Keep unverified polling out of published results.
- Maintain keyboard and touch access. Provide the numbers behind maps and charts. Do not require colour perception, a mouse or a large screen to find a seat.
- Licensed research is a product goal. Existing access uses invitation, authentication and server-side grants. Pricing, contracts, organisation-wide seats, billing and rights to redistribute third-party material remain open decisions. Keep the public data usable and commercial claims verifiable.
