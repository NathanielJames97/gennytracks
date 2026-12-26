import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Minus, Plus } from 'lucide-react';
import { matchesWords } from '../lib/explorer';
import { PartyDot } from './ExplorerFilters';

const percent = (value) => (value * 100).toFixed(1) + '%';
const signed = (points, places = 1) => (points > 0 ? '+' : '') + points.toFixed(places);
const scopeRegions = (model, scope) => model.regions.filter((item) => (item.name === 'Northern Ireland') === (scope === 'NI'));
function scopedParties(model, scope) {
  const eligible = new Set(scopeRegions(model, scope).flatMap((region) => region.allocations.map((list) => list.party)));
  return model.parties.filter((item) => eligible.has(item.party)).map((item) => item.party);
}

function SwingInput({ value, onChange }) {
  const [draft, setDraft] = useState(null);
  const valid = draft === null || (draft !== '' && Number.isFinite(+draft) && +draft >= -20 && +draft <= 20);
  function step(delta) {
    setDraft(null);
    onChange(Math.min(20, Math.max(-20, Number((value + delta).toFixed(3)))));
  }
  return <div className="swing-stepper">
    <label htmlFor="lab-swing">Uniform swing, points</label>
    <div>
      <button className="btn" disabled={value <= -20} aria-label="Decrease swing by 0.5 points" onClick={() => step(-0.5)}><Minus /></button>
      <input id="lab-swing" type="number" min="-20" max="20" step="any" value={draft ?? value} aria-invalid={!valid}
        onFocus={(event) => event.target.select()} onBlur={() => setDraft(null)}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          if (next !== '' && +next >= -20 && +next <= 20) onChange(+next);
        }} />
      <button className="btn" disabled={value >= 20} aria-label="Increase swing by 0.5 points" onClick={() => step(0.5)}><Plus /></button>
    </div>
    {!valid && <span role="status">Enter −20 to 20. Showing {value}.</span>}
  </div>;
}

const keyValue = (row, key) => ['name', 'region', 'reason'].includes(key) ? row[key] :
  key === 'flip' ? Number(row.a.winner !== row.b.winner) : row[key].marginPoints;

function SwingTable({ result }) {
  const [sort, setSort] = useState({ key: 'flip', asc: false });
  const [filter, setFilter] = useState('changes');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const rows = result.rows.filter((row) => {
    const different = row.a.winner !== row.b.winner;
    if (filter === 'diff' && !different) return false;
    if (filter === 'changes' && !(row.aFlip || row.bFlip || different)) return false;
    return !search || matchesWords([row.name, row.region, row.id].join(' '), search);
  }).sort((a, b) => {
    const left = keyValue(a, sort.key);
    const right = keyValue(b, sort.key);
    const value = typeof left === 'string' ? left.localeCompare(right, 'en-GB') : left - right;
    return value * (sort.asc ? 1 : -1) || a.name.localeCompare(b.name, 'en-GB');
  });
  const pages = Math.max(1, Math.ceil(rows.length / 25));
  const active = Math.min(pages - 1, page);
  const move = (next) => { setPage(next); document.getElementById('lab-swing-table')?.scrollIntoView?.({ block: 'start' }); };
  const heading = (key, label) => <th scope="col" aria-sort={sort.key !== key ? 'none' : sort.asc ? 'ascending' : 'descending'}>
    <button onClick={() => { setSort({ key, asc: sort.key !== key || !sort.asc }); setPage(0); }}>
      {label}{sort.key === key && (sort.asc ? <ArrowUp /> : <ArrowDown />)}
    </button>
  </th>;
  return <section className="paper lab-section" id="lab-swing-table">
    <div className="section-line">
      <h2>Constituency outcomes</h2>
      <div className="row">
        <input type="search" value={search} placeholder="Search seats or regions" aria-label="Search swing results"
          onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
        <select value={filter} aria-label="Seat outcomes" onChange={(event) => { setFilter(event.target.value); setPage(0); }}>
          <option value="changes">Changed winners</option>
          <option value="diff">Different winners in A and B</option>
          <option value="all">Every seat in scope</option>
        </select>
      </div>
    </div>
    <p className="lab-note" role="status">{rows.length} of {result.seatCount} seats. The margin is the lead over the runner-up in percentage points.</p>
    {rows.length ? <div className="table-wrap">
      <table className="lab-table lab-swing-table">
        <caption className="sr-only">Baseline and two modelled winners with candidate-level margins</caption>
        <thead><tr>{heading('name', 'Constituency')}{heading('before', '2024 margin')}{heading('a', 'A margin')}{heading('b', 'B margin')}{heading('flip', 'A vs B')}</tr></thead>
        <tbody>{rows.slice(active * 25, active * 25 + 25).map((row) => <tr key={row.id}>
          <th scope="row">{row.name}<small>{row.region}</small></th>
          {['before', 'a', 'b'].map((key) => <td key={key} className={row[key + 'Flip'] ? 'flipped' : ''}>
            <span className="lab-party"><PartyDot party={row[key].winner} />{row[key].winner}</span>
            <small>{row[key].marginPoints.toFixed(1)} pp{row[key + 'Flip'] ? ' · gain' : ''}</small>
          </td>)}
          <td><details><summary>{row.a.winner === row.b.winner ? 'Same winner' : 'Different'}</summary><p>{row.reason}</p></details></td>
        </tr>)}</tbody>
      </table>
    </div> : <div className="empty-state"><h3>No matching seats</h3>
      <button className="link" onClick={() => { setSearch(''); setFilter('all'); setPage(0); }}>Show every seat in scope</button></div>}
    {pages > 1 && <nav className="comparison-pagination" aria-label="Swing result pages">
      <button className="btn" disabled={!active} onClick={() => move(active - 1)}>Previous</button>
      <span>Page {active + 1} of {pages}</span>
      <button className="btn" disabled={active + 1 >= pages} onClick={() => move(active + 1)}>Next</button>
    </nav>}
  </section>;
}

export default function RegionalSwing({ model, result, config, apply }) {
  const change = (patch) => apply({ ...config, ...patch });
  const chooseScope = (scope) => {
    const parties = scopedParties(model, scope);
    change({ scope, party: parties.includes(config.party) ? config.party : parties[0],
      focusRegion: scope === 'NI' ? 'Northern Ireland' : 'Scotland' });
  };
  const parties = scopedParties(model, config.scope);
  const ni = config.scope === 'NI';
  const example = (focusRegion) => apply({ scope: 'GB', party: 'Labour', nationalSwingPoints: 4, focusRegion, focusMultiplier: 2 });
  const differences = result?.rows.filter((row) => row.a.winner !== row.b.winner).length;
  return <>
    <section className="paper lab-section lab-sensitivity" id="lab-sensitivity">
      <div className="section-line">
        <h2>Where does a swing change the winner?</h2>
        <div className="row"><span className="hint">Try an example</span>
          <button className="btn" onClick={() => example('Scotland')}>Scotland</button>
          <button className="btn" onClick={() => example('Yorkshire and The Humber')}>Yorkshire</button>
        </div>
      </div>
      <p className="lab-note">Run A applies the same change wherever the party stood in 2024. Run B concentrates support in one region
        and adjusts the rest to match A’s overall share where possible. These are hypothetical changes.</p>
      <div className="analysis-options">
        <label>Scope<select value={config.scope} onChange={(event) => chooseScope(event.target.value)}>
          <option value="GB">Great Britain · 632 seats</option><option value="NI">Northern Ireland · 18 seats</option>
        </select></label>
        <label>Target party<select value={config.party} onChange={(event) => change({ party: event.target.value })}>
          {!parties.includes(config.party) && <option disabled>{config.party}</option>}
          {parties.map((party) => <option key={party} value={party}>{party}</option>)}
        </select></label>
        <SwingInput value={config.nationalSwingPoints} onChange={(nationalSwingPoints) => change({ nationalSwingPoints })} />
        <label>Run B focus region<select disabled={ni} value={config.focusRegion} onChange={(event) => change({ focusRegion: event.target.value })}>
          {scopeRegions(model, config.scope).map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
        </select></label>
        <label>Focus multiplier<select disabled={ni} value={config.focusMultiplier} onChange={(event) => change({ focusMultiplier: Number(event.target.value) })}>
          {[...new Set([1, 1.5, 2, 3, 4, config.focusMultiplier])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}×</option>)}
        </select></label>
      </div>
      {!parties.includes(config.party) && <p className="boundary-warning">This party has no declared candidate here. Select a party in the chosen area.</p>}
      {!result ? <p role="alert">Unable to calculate this swing with the selected data.</p> : <>
        <dl className="comparison-figures" aria-label="Vote-weighted scenario comparison">
          <div><dt>{result.party} in 2024</dt><dd>{percent(result.baselineTargetShare)}</dd><small>{result.scope} valid votes</small></div>
          <div><dt>Run A · uniform</dt><dd>{percent(result.runATargetShare)}</dd><small>{result.rows.filter((r) => r.aFlip).length} gains or losses</small></div>
          <div><dt>Run B · focused</dt><dd>{percent(result.runBTargetShare)}</dd><small>{result.rows.filter((r) => r.bFlip).length} gains or losses</small></div>
          <div><dt>Different winners in A and B</dt><dd>{differences}</dd><small>of {result.seatCount} seats</small></div>
        </dl>
        <p className="lab-note" role="status">{ni ? 'Northern Ireland is a single region. A and B give the same result.' :
          'Run B applies ' + signed(result.focusSwingPoints) + ' percentage points in ' + result.focusRegion + ' and ' +
          signed(result.outsideSwingPoints) + ' elsewhere in Great Britain. Northern Ireland is excluded.'}
          {' '}{result.aggregateMatches ? 'Overall shares match within tolerance.' :
            'Overall shares could not be matched. B differs by ' + signed(result.aggregateDifference * 100, 3) + ' points.'}</p>
      </>}
      <details className="lab-method"><summary>Technical method and limitations</summary>
        <p>Each declared candidate receives a share of the party’s change in proportion to their votes. Shares stay between 0% and 100%.
          Other candidates divide the remaining votes in their existing proportions. Absent parties keep zero votes.</p>
        <p>Run B uses bisection to find one swing outside the focus region. It targets the vote-weighted share achieved by A across the whole area,
          within 0.000001 percentage points. Eligibility and clipping can prevent a match.</p>
        <p>Both runs keep the 2024 candidates, turnout, valid vote totals and boundaries fixed. Neither estimates future voter behaviour.</p>
      </details>
    </section>
    {result && <SwingTable key={JSON.stringify(config)} result={result} />}
  </>;
}
