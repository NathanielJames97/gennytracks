import React, { useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Map as MapIcon, RotateCcw } from 'lucide-react';
import { partyInk } from '../lib/explorer';
import { num } from '../lib/analysis';
import { PartyDot } from './ExplorerFilters';

const displayShare = (number) => number === '' || number == null ? '' : Number(Number(number).toFixed(2));
const delta = (number) => (number > 0 ? '+' : '') + num(number);
const percent = (points) => Number.isFinite(points) ? points.toFixed(1) + '%' : '—';

export function ShareInput({ party, value, onChange, country }) {
  const id = (country ? 'regional-' : 'share-') + party.replaceAll(' ', '-');
  return <div className="share-input-wrap">
    <label className="sr-only" htmlFor={id}>Requested {country ? country + ' ' : ''}share for {party}</label>
    <input type="number" id={id} min="0" max="100" step="any" inputMode="decimal" value={displayShare(value)}
      onChange={(event) => onChange(party, event.target.value)} onFocus={(event) => event.target.select()} />
    <span aria-hidden="true">%</span>
  </div>;
}

export function SharesEditor({ parties, baseline, shares, achieved, change, reset, total, complete, apply, openTransfers }) {
  const [expanded, setExpanded] = useState(false);
  const [edited, setEdited] = useState('');
  const [balancer, setBalancer] = useState('');
  const missing = parties.some((party) => shares[party] == null || shares[party] === '' || Number(shares[party]) < 0 || shares[party] > 100);
  const toBalance = parties.filter((party) => party !== edited && Number(shares[party]) + 100 - total >= 0 && Number(shares[party]) + 100 - total <= 100);
  const target = toBalance.includes(balancer) ? balancer : toBalance[0];
  const visible = expanded ? parties : parties.filter((party, i) => i < 7 || party === edited || Number(shares[party]) !== baseline[party]);
  const example = parties.length >= 2 && !parties.some((party) => shares[party] !== baseline[party]) && shares[parties[0]] >= 3;
  return <section className="paper shares-editor">
    <div className="section-line">
      <h2>Vote shares</h2>
      <button className="link" onClick={() => { reset(); setEdited(''); setBalancer(''); }}><RotateCcw /> Reset to 2024</button>
    </div>
    <p className="note">Edit a percentage or <button className="link" onClick={openTransfers}>transfer support</button> between parties.</p>
    {!complete && <div className="balance-shares">
      <p role="status"><strong>Total {total.toFixed(2)}%.</strong> {missing ? 'Enter a share between 0 and 100 for each party.' :
        (total > 100 ? 'Remove ' : 'Add ') + Math.abs(100 - total).toFixed(2) + ' percentage points to reach 100%.'}</p>
      {!missing && target && <div className="row">
        <label>Balance with<select value={target} onChange={(event) => setBalancer(event.target.value)}>
          {toBalance.map((party) => <option key={party}>{party}</option>)}
        </select></label>
        <button className="btn" onClick={() => change(target, Number(shares[target]) + 100 - total)}>Set to {(Number(shares[target]) + 100 - total).toFixed(2)}%</button>
      </div>}
    </div>}
    <table className="scenario-shares">
      <caption className="sr-only">Party vote shares in per cent</caption>
      <thead><tr><th scope="col">Party</th><th scope="col">2024</th><th scope="col">Requested</th><th scope="col">Modelled</th></tr></thead>
      <tbody>{visible.map((party) => {
        const changed = Math.abs(Number(shares[party]) - baseline[party]) >= .005;
        return <tr key={party} className={changed ? 'adjusted' : ''}>
          <th scope="row"><span><PartyDot party={party} />{party}</span></th>
          <td>{percent(baseline[party])}</td>
          <td><ShareInput party={party} value={shares[party]} onChange={(name, value) => { setEdited(name); change(name, value); }} /></td>
          <td>{percent(achieved[party])}</td>
        </tr>;
      })}</tbody>
    </table>
    <div className="section-line shares-total">
      {(expanded || visible.length < parties.length) && <button className="link" onClick={() => setExpanded(!expanded)}>
        {expanded ? <>Show fewer <ChevronUp /></> : <>All {num(parties.length)} parties <ChevronDown /></>}
      </button>}
      <span className={complete ? 'valid' : 'invalid'}>Total {total.toFixed(2)}%</span>
    </div>
    {example && <button className="btn try-scenario" onClick={() => apply(parties[0], parties[1], 3)}>
      Try moving 3 points from {parties[0]} to {parties[1]} <ArrowRight />
    </button>}
  </section>;
}

export function SeatProjection({ counts, changed, seats, geography, onView, error, onApply, canApply, applied }) {
  const max = Math.max(1, ...counts.flatMap(({ baseline, projected }) => [baseline, projected]));
  return <section className="paper seat-projection">
    <div className="section-line"><h2>Projected seats</h2><span className="note">{num(seats)} in {geography}</span></div>
    {!error ? <>
      <p className="note" role="status">{changed ? <button className="link" onClick={() => onView(true)}>
        {num(changed)} {changed === 1 ? 'winner changes' : 'winners change'} <ArrowRight />
      </button> : 'Winners match the 2024 result.'} <span className="marker-key">2024 seats</span></p>
      <table className="scenario-shares projected-bars">
        <caption className="sr-only">2024 results and projected seats by party</caption>
        <thead><tr><th>Party</th><th>2024</th><th className="scenario-bars"><span className="sr-only">Comparison</span></th><th>Seats</th><th>Change</th></tr></thead>
        <tbody>{counts.map(({ party, change, projected, baseline }) => <tr key={party}>
          <th scope="row"><span><PartyDot party={party} />{party}</span></th>
          <td>{num(baseline)}</td>
          <td className="scenario-bars"><div aria-hidden="true"><div style={{ width: projected * 100 / max + '%', background: partyInk(party) }} />
            <i style={{ left: baseline * 100 / max + '%' }} /></div></td>
          <td><strong>{num(projected)}</strong></td>
          <td className={change > 0 ? 'gain' : change < 0 ? 'loss' : ''}>{delta(change)}</td>
        </tr>)}</tbody>
      </table>
      <div className="row seat-projection-actions">
        <button className="btn primary" onClick={() => onApply(true)} disabled={!canApply}><MapIcon />Show scenario on map</button>
        <button className="btn" onClick={() => onView(Boolean(changed))}>Inspect seats <ArrowRight /></button>
        {applied && <button className="link" onClick={() => onApply(false)}>Remove from map</button>}
      </div>
    </> : <p className="boundary-warning" role="alert">{error}</p>}
    <p className="note">Modelled from the 2024 result. Only candidates on the ballot can receive votes. {geography !== 'United Kingdom' && 'Seats outside ' + geography + ' stay at their declared result.'}</p>
  </section>;
}
