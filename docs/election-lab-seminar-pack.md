# Election Lab seminar pack: votes, seats and boundaries

- **Length:** 50 minutes
- **Audience:** university students in politics, journalism, data, or methods
- **Materials:** a projector or individual devices, the Election Lab tables, and the worked examples below. No student account is needed for a local classroom run.

## Learning goals

By the end, students should be able to:

1. distinguish a declared constituency result from a modelled counterfactual;
2. explain how FPTP and regional D'Hondt turn votes into seats differently;
3. reproduce a small D'Hondt allocation and identify its tie rule;
4. describe what is held fixed and what the model leaves out; and
5. cite a data release, method version, boundary set, and source.

## Schedule and student tasks

### 0-5 minutes: frame the comparison

Open **Election Lab** and read its release and method labels aloud. Ask students
to write one sentence completing: “The 2024 column is ___; the D'Hondt column
is ___.”

**Prompt:** Which values are observations from the election, and which are
produced by a rule applied after the election?

### 5-12 minutes: read the national table

Students choose three parties and record their 2024 votes, FPTP seats, and
regional D'Hondt seats. Ask them to rank the parties by votes and then by each
seat column.

**Prompt:** Which differences look large? Does a national vote share directly
set the number of D'Hondt seats in this model?

### 12-23 minutes: calculate D'Hondt by hand

Give groups five seats and three lists:

| List | Votes |
| --- | ---: |
| Alpha | 1,000 |
| Beta | 500 |
| Gamma | 300 |

Each list's successive quotients are votes divided by 1, 2, 3, and so on.
Award one seat at a time to the largest next quotient. For the exact 500-to-500
tie, use the Lab's declared convention: list display label in en-GB alphabetical
order, then stable list ID.

**Task:** show each winning quotient and total the seats after five rounds.

### 23-34 minutes: inspect a region

Select **Yorkshire and The Humber**. Students note the fixed valid vote total,
2024 constituency seat count, and the FPTP and D'Hondt totals. They then pick a
party and explain why its regional D'Hondt total is determined by the whole
region rather than by one constituency.

**Task:** write a two-sentence caption that calls the D'Hondt column a
counterfactual and names the fixed-vote assumption.

### 34-43 minutes: Hull and East Yorkshire geography exercise

Use these six included constituencies as a clearly bounded local teaching
subset. The subset is **not** an official electoral region. In the model, all
six feed into the full **Yorkshire and The Humber** region, which has 54 seats.
The local table is useful for comparing boundaries and declared winners; do
not allocate a separate six-seat D'Hondt result from it.

| 2024 constituency | 2019 notional winner on 2024 boundary | 2024 declared FPTP winner | 2024 valid votes |
| --- | --- | --- | ---: |
| Kingston upon Hull East | Labour | Labour | 29,816 |
| Kingston upon Hull North and Cottingham | Labour | Labour | 38,228 |
| Kingston upon Hull West and Haltemprice | Conservative | Labour | 38,178 |
| Beverley and Holderness | Conservative | Conservative | 44,897 |
| Bridlington and The Wolds | Conservative | Conservative | 42,937 |
| Goole and Pocklington | Conservative | Conservative | 49,742 |

**Tasks:**

- Count which of the six boundaries have the same notional and declared winner.
- Identify the boundary with a winner change.
- Find these seats in the map and use the table alternative to confirm the
  names and winners.
- Explain why the six-seat subset must not be described as the D'Hondt region.

### 43-50 minutes: limits and attribution

Students pair up to identify one claim supported by the released data and one
claim the counterfactual cannot establish. Close by asking them to name the
release ID and list the three source families.

**Exit ticket:** “A newsroom can accurately say ___, but should not infer ___.”

## Lecturer guide and answers

### Hand calculation

The five seats go Alpha, Alpha, Beta, Alpha, Gamma. The second seat is an exact
500-to-500 quotient tie; the published alphabetical convention awards it to
Alpha. Final allocation: **Alpha 3, Beta 1, Gamma 1**. Students can show the
quotient rows: Alpha 1000, 500, 333.33, 250; Beta 500, 250; Gamma 300. The
next highest quotient is selected after each award.

### Regional view

Yorkshire and The Humber has **54 seats** and **2,221,947 valid votes** in the
frozen 2024 data. The fixed-vote regional allocation is Labour 24, Conservative
13, Reform UK 9, Green 4, and Liberal Democrats 4. The regional allocation is
made from lists' combined votes across every constituency in the region. It
does not move or change any vote.

### Hull and East Yorkshire exercise

Five of the six listed seats have the same named winner in the notional and
declared columns. **Kingston upon Hull West and Haltemprice** changes from a
Conservative notional winner to a Labour declared winner. The 2019 column is a
published notional party-total model on 2024 boundaries, not a declared 2019
candidate result. The six-seat local subset is not the model region; the Lab
uses the full Yorkshire and The Humber total of 54 seats.

### Discussion points and misconceptions to surface

- A 2024 constituency winner is a declared result. A D'Hondt row is a
  counterfactual produced from the 2024 votes and the specified allocation
  rule.
- The regional model has no threshold. Each recorded list is eligible.
- Each named independent candidate is allocated as a separate one-candidate
  list. The UK headline may aggregate those seats as “Independent”; unrelated
  independents are not pooled in a region.
- Northern Ireland is included as its own 18-seat region.
- Exact quotient ties use alphabetical list label in en-GB ordering, then a
  stable list ID. This is a reproducible teaching convention, not a statutory
  countback procedure.
- The model does not simulate transfers, turnout, campaign effects, candidate
  lists, party entry or exit, coalition bargaining, or compensatory seats.
- An unavailable value is missing, not zero. Invalid-vote totals are available
  for all 650 declared 2024 seats; the 2019 notional snapshot has no invalid
  vote coverage.

## Attribution for classroom handouts

Use the frozen release **gennytracks-election-lab-v1**, model
**regional-dhondt-fixed-votes-v1**, and 2024 boundary set. Cite the House of
Commons Library 2024 results (Open Parliament Licence v3.0), the UK Parliament
Election Results 2019 notional snapshot (Open Parliament Licence v3.0), and
Automatic Knowledge 2024 constituency geometry (CC BY 4.0). Preserve the
source links and identify any adapted extracts. Full file hashes and source
notes are in `public/data/lab-releases/v1/manifest.json` and the beta note.
