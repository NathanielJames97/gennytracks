# GennyTracks design guide

Use the published result as the starting point. The first screen connects the
parliament diagram, party totals and the actual constituencies. Each mark in
the diagram counts one seat. The table gives the same information in words
and numbers, with a path from the candidate to the source.

- Use the Public Sans variable font bundled with the app. Align numerical
  columns with tabular digits. Keep the year, unit and denominator visible.
- Follow the colour and spacing tokens in `src/App.css`. White paper and
  light blue water keep the party palette distinct. Pair colour with names,
  symbols or counts. Use the common party colour helper in maps and charts.
- Keep place search and filters together. Keep the active selection when
  switching between map and table. Let longer research tasks use the full
  page. Use buttons for actions and links for evidence people can revisit.
- On phones, stack the results and geography and keep actions reachable
  without horizontal page scrolling. Give wide data tables their own scroll
  area. Keep a visible keyboard focus, Escape dismissal and a labelled
  alternative for interactive graphics.
- Label declared, grouped and modelled data where a number is interpreted.
  Show missing data explicitly. Preserve the year, geography and source on
  exports. Keep private notes out of public links and briefings.

The parliament mark and seating graphic are drawn locally. Icons are Lucide.
The map uses the election archive and Natural Earth context. See
[provenance](docs/data-provenance.md) and the [release checks](docs/research-workspace-playtest.md).
