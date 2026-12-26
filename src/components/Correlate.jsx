import React, { useState } from 'react';
import { ArrowRight, Map as MapIcon, Users } from 'lucide-react';
import { pct, pctAdaptive } from '../lib/analysis';
import { linearFit, median, censusValue } from '../lib/census';
import { partyInk } from '../lib/explorer';
import { CensusRows, MetricNote } from './CensusPanel';

function extent(points, key) {
  const values = points.map((p) => p[key]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const span = high - low || Math.max(high * 0.1, 0.05);
  return [Math.max(0, low - span * 0.07), high + span * 0.07];
}

function Scatter({ points, metric, outcome, fit, selected, onFocus, onSelect }) {
  const [x1, x2] = extent(points, 'x');
  const [y1, y2] = extent(points, 'y');
  const x = (value) => 54 + 606 * (value - x1) / (x2 - x1);
  const y = (value) => 344 - 328 * (value - y1) / (y2 - y1);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const step = (e) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const i = points.indexOf(selected);
      const next = i + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1);
      onFocus(points[(next + points.length) % points.length].seat.id);
    }
  };
  const label = (p) => [p.seat.name, censusValue(metric, p.x), pctAdaptive(p.y)].join(' · ');
  const xLabel = (n) => metric.unit === 'people' ? Math.round(n).toLocaleString('en-GB') : pct(n, (x2 - x1 < 0.1) ? 2 : 1);
  return <figure className="scatter-figure">
    <figcaption>{outcome.label} · 2024</figcaption>
    <svg className="scatter" viewBox="0 0 710 378" role="img" aria-label={metric.label + ' and ' + outcome.label + ' for ' + points.length + ' seats. Values in the table below.'}>
      <defs><clipPath id="scatter-clip"><rect x="54" y="16" width="606" height="328" /></clipPath></defs>
      {ticks.map((k) => {
        const yi = y1 + (y2 - y1) * k;
        const xi = x1 + (x2 - x1) * k;
        return <g key={k}>
          <line x1="54" y1={y(yi)} x2="660" y2={y(yi)} />
          <text x="46" y={y(yi) + 5} textAnchor="end">{pct(yi, y2 - y1 < 0.1 ? 2 : 0)}</text>
          <line x1={x(xi)} x2={x(xi)} y1="16" y2="344" />
          <text x={x(xi)} y="366" textAnchor="middle">{xLabel(xi)}</text>
        </g>;
      })}
      {points.map((p) => <circle key={p.seat.id} cx={x(p.x)} cy={y(p.y)} r="5.1"
        onPointerEnter={() => onFocus(p.seat.id)} onClick={() => onFocus(p.seat.id)}
        fill={partyInk(p.seat.partyGroup, p.seat.colour)}>
        <title>{label(p)}</title>
      </circle>)}
      {fit && <line clipPath="url(#scatter-clip)" className="trend"
        x1="54" x2="660" y1={y(fit.at(x1))} y2={y(fit.at(x2))} />}
      <circle className="focus-point" cx={x(selected.x)} cy={y(selected.y)} r="8.5"
        fill={partyInk(selected.seat.partyGroup, selected.seat.colour)} />
    </svg>
    <p className="axis-label">{metric.label}</p>
    <div className="scatter-selected">
      <div><strong>{selected.seat.name}</strong>
        <span><i className="party-dot" style={{ background: partyInk(selected.seat.partyGroup, selected.seat.colour) }} />{selected.seat.partyGroup}</span>
      </div>
      <div><small>Census</small><strong>{censusValue(metric, selected.x)}</strong></div>
      <div><small>Election</small><strong>{pctAdaptive(selected.y)}</strong></div>
      <button className="btn" onKeyDown={step} onClick={() => onSelect(selected.seat)} aria-describedby="chart-hint">
        Open seat <ArrowRight /></button>
    </div>
    <p className="hint" id="chart-hint">Each dot is one constituency, coloured by winner. Select a dot or focus “Open seat” and use the arrow keys.</p>
  </figure>;
}

function PartyMedians({ points, metric, outcome }) {
  const byParty = new Map();
  for (const p of points) {
    if (!byParty.has(p.seat.partyGroup)) byParty.set(p.seat.partyGroup, []);
    byParty.get(p.seat.partyGroup).push(p);
  }
  return <section className="median-table">
    <h3>Median by winning party</h3>
    <p className="hint">{metric.label} and {outcome.label.toLowerCase()} in seats won by each party.</p>
    <table>
      <thead><tr><th scope="col">Party</th><th scope="col" className="num">Seats</th><th scope="col" className="num">Census</th>
        <th scope="col" className="num">Election</th></tr></thead>
      <tbody>{[...byParty.entries()].sort((a, b) => b[1].length - a[1].length).map(([party, list]) =>
        <tr key={party}><th scope="row"><div className="party-label">
          <i className="party-dot" style={{ background: partyInk(party, list[0].seat.colour) }} />{party}</div></th>
          <td className="num">{list.length}</td><td className="num">{censusValue(metric, median(list.map((p) => p.x)))}</td>
          <td className="num">{pctAdaptive(median(list.map((p) => p.y)))}</td>
        </tr>)}</tbody>
    </table>
  </section>;
}

export default function Correlate({ seats, metrics, metric, outcomes, outcome, points, onSelect, onChange, onOutcome, onView }) {
  const [focus, setFocus] = useState(null);
  if (!metric) return <p className="hint">This dataset has no census measures.</p>;
  const fit = linearFit(points);
  const r = fit?.r;
  const selected = points.find((p) => p.seat.id === focus) || points[0];
  return <>
    <div className="comparison-controls">
      <label>Census measure<select value={metric.seatKey} onChange={(e) => onChange(e.target.value)}>
        {metrics.map((m) => <option key={m.seatKey} value={m.seatKey}>{m.label}</option>)}
      </select></label>
      <label>2024 election measure<select value={outcome.key} onChange={(e) => onOutcome(e.target.value)}>
        {outcomes.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
      </select></label>
      <div className="row">
        <button className="btn" onClick={() => onView('census')}><Users />Census profiles</button>
        <button className="btn" onClick={() => onView('overview')}><MapIcon />Map</button>
      </div>
    </div>
    <section className="compare-panel correlate">
      <div className="scatter-layout">
        {selected ? <Scatter {...{ points, metric, outcome, fit, selected, onSelect }} onFocus={setFocus} />
          : <p className="empty-state">No seats have both values. Choose another measure or clear your filters.</p>}
        <aside>
          <h2>Reading the chart</h2>
          <dl className="comparison-figures" aria-live="polite">
            <div><dt>Pearson’s r</dt><dd>{fit ? r.toFixed(3) : '—'}</dd></div>
            <div><dt>Paired seats</dt><dd>{points.length} <small>of {seats.length}</small></dd></div>
          </dl>
          <p>{!fit ? 'A correlation needs at least three seats and variation in both measures.' :
            Math.abs(r) < 0.15 ? 'There is little linear association between these two measures for the selected seats.' :
            'Seats with higher values for the census measure tend to have ' + (r < 0 ? 'lower' : 'higher') + ' values for the election measure.'}</p>
          {fit && <p className="hint">The line shows a linear fit. All seats have equal weight. These are area averages. They cannot establish cause or tell us how individuals voted.</p>}
          {points.length < seats.length && <p className="hint">{seats.length - points.length} excluded for missing data{outcome.party ? ' or because the party did not stand' : ''}.</p>}
          <p className="hint">2024 constituencies · Census 2021 in England, Wales and Northern Ireland, 2022 in Scotland.</p>
          <MetricNote metric={metric} />
        </aside>
      </div>
      {selected && <div className="scatter-breakdown">
        <CensusRows key={metric.seatKey + outcome.key} {...{ metric, outcome, points, onSelect }} onFocus={setFocus} />
        <PartyMedians {...{ points, metric, outcome }} />
      </div>}
    </section>
  </>;
}
