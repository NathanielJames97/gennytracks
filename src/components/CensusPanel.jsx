import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Map, ScatterChart, Table2 } from 'lucide-react';
import { censusSeries, censusValue, histogram, median } from '../lib/census';
import { matchesWords, partyInk } from '../lib/explorer';
import { pct, pctAdaptive } from '../lib/analysis';

const CENSUS_SOURCE_LINKS = {
  'ons-census-2021': [
    { label: 'ONS / Nomis Census 2021 tables', href: 'https://www.nomisweb.co.uk/census/2021/bulk' },
    { label: 'ONS July 2024 constituency lookup', href: 'https://www.data.gov.uk/dataset/f004674d-d0db-467b-9bd7-009b9d1e2fc6/msoa-2021-to-westminster-parliamentary-constituency-july-2024-best-fit-lookup-in-ew' },
  ],
  'nrs-census-2022': [
    { label: 'NRS Census 2022 output-area tables', href: 'https://www.scotlandscensus.gov.uk/documents/2022-output-area-data/' },
    { label: 'NRS OA22 to UKPC24 lookup', href: 'https://nrscotland.gov.uk/publications/2022-census-geography-products/' },
  ],
  'nisra-census-2021': [
    { label: 'NISRA 2021 PCON24 table', href: 'https://build.nisra.gov.uk/en/custom/data?d=PEOPLE&v=PARLCON24&v=AGE_BAND_AGG11' },
    { label: 'NISRA Crown copyright and licence', href: 'https://www.nisra.gov.uk/crown-copyright' },
  ],
};

export default function CensusPanel({ seat }) {
  if (!seat) return null;
  if (!seat.census) {
    return (
      <section className="census-panel">
        <h2 className="compact-heading sub">Census context</h2>
        <p className="note">
          There is no census profile for this result. Open the 2024 general election to explore census measures.
        </p>
      </section>
    );
  }

  const c = seat.census;

  const rows = [
    { label: 'Residents aged 65 and over', value: c.age65Plus, format: (v) => pct(v, 1) },
    { label: 'Owner occupation or shared ownership', value: c.ownerOccupiedShare, format: (v) => pct(v, 1) },
    { label: 'Deprived households', value: c.deprived, format: (v) => pct(v, 1) },
    { label: 'Level 4 qualifications or above (England and Wales, age 16+)', value: c.degree, format: (v) => pct(v, 1) },
    { label: 'Level 4 qualifications or above (Northern Ireland, age 16+)', value: c.niLevel4PlusShare, format: (v) => pct(v, 1) },
    { label: 'Degree-level qualifications or above (Scotland, age 16+)', value: c.scotlandDegreeShare, format: (v) => pct(v, 1) },
    { label: 'No qualifications', value: c.noQualifications, format: (v) => pct(v, 1) },
    { label: 'Ethnic minority', value: c.minority, format: (v) => pct(v, 1) },
    { label: 'White British', value: c.whiteBritish, format: (v) => pct(v, 1) },
    { label: 'No religion', value: c.noReligion, format: (v) => pct(v, 1) },
    { label: 'Christian', value: c.christian, format: (v) => pct(v, 1) },
    { label: 'Muslim', value: c.muslim, format: (v) => pct(v, 1) },
    { label: 'Hindu', value: c.hindu, format: (v) => pct(v, 1) },
  ].filter((r) => Number.isFinite(r.value));

  return (
    <section className="census-panel">
      <h2 className="compact-heading sub">Who lives here · Census {c.censusYear}</h2>
      <dl className="census-stats">
        <div>
          <dt>Residents (Census {c.censusYear})</dt>
          <dd>{c.population?.toLocaleString('en-GB') ?? '—'}</dd>
        </div>
        <div>
          <dt>Electorate (2024)</dt>
          <dd>{seat.electorate?.toLocaleString('en-GB') ?? '—'}</dd>
        </div>
      </dl>

      <table className="census-table">
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td className="num">{r.format(r.value)}</td>
              <td className="bar-cell">
                <span
                  className="mini-bar"
                  style={{ width: `${Math.min(100, r.value * 100)}%` }}
                  aria-hidden="true"
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {Number.isFinite(c.deprivationIndex) && (
        <p className="note">
          Deprivation index {c.deprivationIndex.toFixed(2)} of a possible 4
          (ONS TS011).
        </p>
      )}
      <p className="note muted">
        {c.censusSource}. {c.censusMethod}. Age is the share of all
        residents aged 65+. The measure for housing divides owner-occupied households in
        Scotland and Northern Ireland, and owned or shared-ownership households
        in England and Wales, by all occupied households. Education category labels and thresholds
        differ by country, as noted above.
        {(CENSUS_SOURCE_LINKS[c.censusSourceId] ?? []).map((source, index) => (
          <React.Fragment key={source.href}>
            {index > 0 ? ' · ' : ''}
            <a href={source.href} target="_blank" rel="noreferrer">{source.label}</a>
          </React.Fragment>
        ))}
      </p>
    </section>
  );
}

const PAGE_SIZE = 12;

export function CensusRows({ points, metric, outcome, onSelect, onFocus }) {
  const [query, setQuery] = useState('');
  const [desc, setDesc] = useState(true);
  const [column, setColumn] = useState('x');
  const [page, setPage] = useState(0);
  const rows = useMemo(() => points.filter((p) => matchesWords(p.seat.name + ' ' + p.seat.id, query))
    .sort((a, b) => (a[column] - b[column]) * (desc ? -1 : 1) || a.seat.name.localeCompare(b.seat.name)),
  [points, query, column, desc]);
  const last = Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1);
  const index = Math.min(page, last);
  const sort = (key, label) => <th scope="col" className="num" aria-sort={column !== key ? 'none' : desc ? 'descending' : 'ascending'}>
    <button onClick={() => { setColumn(key); setDesc(key !== column || !desc); setPage(0); }}>
      {label}{column === key && (desc ? <ArrowDown /> : <ArrowUp />)}</button></th>;
  return <section className="census-rows">
    <div className="between"><h3>Constituencies ({rows.length})</h3>
      <input type="search" placeholder="Find in these seats" aria-label="Find in these seats" value={query}
        onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
    </div>
    {rows.length ? <>
      <table><thead><tr><th scope="col">Constituency</th>{sort('x', outcome ? 'Census' : 'Value')}
        {outcome && sort('y', 'Election')}</tr></thead>
        <tbody>{rows.slice(index * PAGE_SIZE, (index + 1) * PAGE_SIZE).map(({ seat, x, y }) =>
          <tr key={seat.id} onPointerEnter={() => onFocus?.(seat.id)}>
            <th scope="row">
              <button className="link" onFocus={() => onFocus?.(seat.id)} onClick={() => onSelect(seat)}>{seat.name}</button>
              <small><i className="party-dot" style={{ background: partyInk(seat.partyGroup, seat.colour) }} />{seat.partyGroup}</small>
            </th><td className="num">{censusValue(metric, x)}</td>{outcome && <td className="num">{pctAdaptive(y)}</td>}
          </tr>)}</tbody>
      </table>
      {last > 0 && <div className="comparison-pagination">
        <button className="btn" onClick={() => setPage(index - 1)} disabled={!index} aria-label="Previous seats"><ChevronLeft /></button>
        <span>{index + 1} of {last + 1}</span>
        <button className="btn" onClick={() => setPage(index + 1)} disabled={index === last} aria-label="Next seats"><ChevronRight /></button>
      </div>}
    </> : <p className="hint">No seats match that search.</p>}
  </section>;
}

export function MetricNote({ metric }) {
  const coverage = Object.entries(metric.coverageByCountry || {}).filter(([, n]) => n > 0);
  const sources = [...new Set(Object.values(metric.sourceIds || {}))];
  return <div className="measure-note">
    <p>{metric.seatKey === 'population' ? 'Usual residents recorded in each national census.' : metric.definition || metric.hint}</p>
    {coverage.length > 0 && <p>Coverage across the full dataset · {coverage.map(([country, n]) => country + ' ' + n).join(', ')}</p>}
    <p>Sources · {sources.length ? sources.map((id) => CENSUS_SOURCE_LINKS[id]?.[0]).filter(Boolean)
      .map((item) => <a key={item.href} href={item.href} target="_blank" rel="noreferrer">{item.label}</a>) :
      metric.sourceUrl ? <a href={metric.sourceUrl} target="_blank" rel="noreferrer">{metric.source}</a> : metric.source}</p>
  </div>;
}

function Distribution({ metric, points, onSelectSeat, onView }) {
  const [band, setBand] = useState(null);
  const people = metric.unit === 'people';
  const bins = histogram(points, people);
  const max = Math.max(...bins.map((b) => b.points.length));
  const mid = median(points.map((p) => p.x));
  const label = (n) => censusValue(metric, n);
  const edge = (n) => people ? label(n) : +(n * 100).toFixed(3) + '%';
  const interval = (b) => edge(b.lower) + (b.last ? ' to ' : ' to under ') + edge(b.upper);
  const active = bins[band];
  return <section className="measure-detail">
    <div className="between"><h2>{metric.label}</h2>
      <div className="row">
        <button className="btn" onClick={() => onView('overview')}><Map />Map</button>
        <button className="btn" onClick={() => onView('list')}><Table2 />Table</button>
        <button className="btn primary" onClick={() => onView('correlate')}><ScatterChart />Compare</button>
      </div></div>
    {points.length ? <>
      <dl className="comparison-figures">
        <div><dt>Seats with data</dt><dd>{points.length}</dd></div>
        <div><dt>Lowest</dt><dd>{label(Math.min(...points.map((p) => p.x)))}</dd></div>
        <div><dt>Median</dt><dd>{label(mid)}</dd></div>
        <div><dt>Highest</dt><dd>{label(Math.max(...points.map((p) => p.x)))}</dd></div>
      </dl>
      <h3>Seats by {people ? 'population' : 'percentage'}</h3>
      <p className="hint">Select a bar to narrow the list below. Exports include the full distribution.</p>
      <div className="histogram" role="group" aria-label={'Distribution of ' + metric.label}>
        {bins.map((bin, index) => {
          const count = bin.points.length;
          const text = interval(bin) + ' · ' + count + (count === 1 ? ' seat' : ' seats');
          return <button key={index} title={text} aria-label={text} aria-pressed={band === index} disabled={!count}
            onClick={() => setBand(band === index ? null : index)}>
            <strong>{count}</strong><span style={{ height: count / max * 80 + '%' }} />
          </button>;
        })}
      </div>
      <div className="between histogram-axis"><span>{edge(bins[0].lower)}</span>
        <span>{edge(bins.at(-1).upper)}</span></div>
      {active && <div className="active-filters"><strong>{interval(active)}</strong>
        <button onClick={() => setBand(null)}>All ranges</button></div>}
    </> : <p className="boundary-warning">No seats in this selection have that measure. Change the measure or clear the filters.</p>}
    <MetricNote metric={metric} />
    {points.length > 0 && <CensusRows key={band} metric={metric} points={active?.points || points} onSelect={onSelectSeat} />}
  </section>;
}

export function CensusOverview({ summary, seats, onSelectSeat, current, onChange, onView }) {
  const metrics = summary?.census?.metrics || [];
  const rows = metrics.map((metric) => {
    const points = censusSeries(metric, seats);
    return { metric, points, mid: median(points.map((p) => p.x)) };
  });
  const selected = rows.find((row) => row.metric.seatKey === current) || rows[0];
  if (!selected) return <p className="hint">This election has no census measures.</p>;
  return <div className="census-overview">
    <aside className="measures-menu">
      <h2>Measures</h2>
      <p className="hint">2024 boundaries · Census 2021 in England, Wales and Northern Ireland, 2022 in Scotland.</p>
      <div className="measure-choices">
        <div className="between"><span>Measure</span><span>Median</span></div>
        {rows.map(({ metric, mid }) => <button key={metric.seatKey} onClick={() => onChange(metric.seatKey)}
          aria-pressed={metric.seatKey === selected.metric.seatKey}>
          <span>{metric.label}</span><strong>{censusValue(metric, mid)}</strong>
        </button>)}
      </div>
      <select aria-label="Census measure" value={selected.metric.seatKey} onChange={(event) => onChange(event.target.value)}>
        {metrics.map((metric) => <option key={metric.seatKey} value={metric.seatKey}>{metric.label}</option>)}
      </select>
    </aside>
    <Distribution key={selected.metric.seatKey + seats.map((s) => s.id).join()} {...selected} onSelectSeat={onSelectSeat} onView={onView} />
  </div>;
}

export { pctAdaptive };
