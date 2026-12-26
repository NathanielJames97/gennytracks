import React, { useMemo, useState } from 'react';
import { ChevronRight, ChevronDown, ChevronUp, ArrowLeft } from 'lucide-react';
import { allocateDhondt } from '../lib/election-lab.mjs';
import { num } from '../lib/analysis';
import { PartyDot } from './ExplorerFilters';

const percent = (share) => Number.isFinite(share) ? (share * 100).toFixed(1) + '%' : '—';
const delta = (n) => (n > 0 ? '+' : '') + num(n);

function MoreRows({ expanded, toggle, label, count }) {
  return <button className="link" onClick={() => toggle(!expanded)} aria-expanded={expanded}>
    {expanded ? <ChevronUp /> : <ChevronDown />}{expanded ? 'Hide ' + label + ' without seats' : 'Show all ' + count + ' ' + label}
  </button>;
}

function NationalAllocation({ model }) {
  const [all, setAll] = useState(false);
  const parties = model.parties.filter((row) => all || row.fptpSeats || row.dhondtSeats);
  const maximum = Math.max(...model.parties.flatMap((p) => [p.fptpSeats, p.dhondtSeats]));
  return <section className="paper lab-section" id="lab-seat-counterfactual" aria-labelledby="lab-seat-heading">
    <h2 id="lab-seat-heading">What if the voting system changed?</h2>
    <p className="lab-note">Keep all {num(model.totalValidVotes)} valid votes from 2024. Compare first past the post (FPTP)
      with a hypothetical allocation of the same {num(model.totalSeats)} seats to regional lists using D’Hondt.</p>
    <div className="allocation-key"><span>Declared FPTP</span><span>Modelled D’Hondt</span></div>
    <div className="table-wrap">
      <table className="lab-national-table lab-table">
        <caption className="sr-only">National party seat totals in the 2024 election and the fixed-vote regional list model</caption>
        <thead><tr><th scope="col">Party</th><th className="num" scope="col">Vote %</th>
          <th scope="col" className="lab-bars">Seats</th>
          <th className="num" scope="col">FPTP</th><th className="num" scope="col">D’Hondt</th><th className="num" scope="col">Change</th></tr></thead>
        <tbody>{parties.map((p) => <tr key={p.party}>
          <th scope="row"><span className="lab-party"><PartyDot party={p.party} />{p.party}</span></th>
          <td className="num">{percent(p.voteShare)}</td>
          <td className="lab-bars"><div aria-hidden="true">
            <span style={{ width: p.fptpSeats * 100 / maximum + '%' }} />
            <span style={{ width: p.dhondtSeats * 100 / maximum + '%' }} />
          </div></td>
          <td className="num">{num(p.fptpSeats)}</td><td className="num">{num(p.dhondtSeats)}</td>
          <td className={'num lab-delta' + (p.seatChange > 0 ? ' gain' : p.seatChange < 0 ? ' loss' : '')}>{delta(p.seatChange)}</td>
        </tr>)}</tbody>
        <tfoot><tr><th scope="row">UK total</th><td className="num">100%</td><td className="lab-bars" />
          <td className="num">{num(model.totalSeats)}</td><td className="num">{num(model.totalAllocatedSeats)}</td><td className="num">0</td></tr></tfoot>
      </table>
    </div>
    <MoreRows label="parties" expanded={all} toggle={setAll} count={model.parties.length} />
    <p className="lab-note">The Independent row combines {num(model.independentLists.length)} separate candidate lists.
      Each independent competes individually in their region. Changing the voting system could also change turnout and voter choices.
      This calculation holds both fixed.</p>
  </section>;
}

function SeatAwards({ region }) {
  const awards = useMemo(() => {
    const rows = [];
    allocateDhondt(region.allocations, region.seats, (award) => rows.push(award));
    return rows;
  }, [region]);
  return <details className="lab-method">
    <summary>How each seat was awarded</summary>
    <p>Divide each list’s votes by one plus its seats so far. The highest quotient wins the next seat.
      Ties use alphabetical order by list label, then list ID. Only the displayed numbers are rounded.</p>
    <div className="table-wrap">
      <table className="lab-table">
        <caption className="sr-only">Winning list and quotient for each seat in {region.name}</caption>
        <thead><tr><th>Seat</th><th>List</th><th className="num">Votes ÷ divisor</th><th className="num">Quotient</th></tr></thead>
        <tbody>{awards.map(({ seat, label, votes, divisor }) => <tr key={seat}>
          <th scope="row">{seat}</th><td>{label}</td><td className="num">{num(votes)} ÷ {divisor}</td>
          <td className="num">{(votes / divisor).toLocaleString('en-GB', { maximumFractionDigits: 2 })}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}

function RegionalAllocation({ model, region, onRegion }) {
  const [all, setAll] = useState(false);
  const selected = model.regions.find((r) => r.name === region);
  const change = (value) => { setAll(false); onRegion(value); };
  const lists = selected?.allocations.filter((list) => all || list.seats);
  return <section className="paper lab-section" id="lab-region-detail" aria-labelledby="lab-region-heading">
    <h2 id="lab-region-heading">Regional allocations</h2>
    <p className="lab-note">Each region keeps its 2024 seat count. Every list qualifies, with no minimum vote share.</p>
    <label className="lab-region-picker"><span className="sr-only">Inspect region</span>
      <select value={region} onChange={(event) => change(event.target.value)}>
        <option value="UK">All {model.regions.length} regions · {num(model.totalSeats)} seats</option>
        {model.regions.map((item) => <option key={item.name} value={item.name}>{item.name} · {num(item.seats)} seats</option>)}
      </select>
    </label>
    {!selected ? <div className="table-wrap">
      <table className="lab-table lab-region-table">
        <caption className="sr-only">2024 seats allocated region by region with fixed votes</caption>
        <thead><tr><th scope="col">Electoral region</th><th className="num" scope="col">Valid votes</th><th className="num" scope="col">Seats</th></tr></thead>
        <tbody>{model.regions.map((row) => (
          <tr key={row.name}><th scope="row"><button className="link" onClick={() => change(row.name)}>{row.name}<ChevronRight /></button></th>
            <td className="num">{num(row.validVotes)}</td><td className="num">{num(row.allocatedSeats)}</td></tr>
        ))}</tbody>
        <tfoot><tr><th scope="row">United Kingdom</th><td className="num">{num(model.totalValidVotes)}</td><td className="num">{num(model.totalAllocatedSeats)}</td></tr></tfoot>
      </table>
    </div> : <>
      <div className="table-wrap">
        <table className="lab-table lab-allocation-table">
          <caption className="sr-only">{selected.name} regional D’Hondt allocation</caption>
          <thead><tr><th scope="col">Party or independent</th><th className="num" scope="col">Votes</th>
            <th className="num" scope="col">Share</th><th className="num" scope="col">Seats</th></tr></thead>
          <tbody>{lists.map((list) => <tr key={list.id}>
            <th scope="row"><span className="lab-party"><PartyDot party={list.party} />{list.label}</span></th>
            <td className="num">{num(list.votes)}</td><td className="num">{percent(list.voteShare)}</td><td className="num">{num(list.seats)}</td>
          </tr>)}</tbody>
          <tfoot><tr><th scope="row">Region total</th><td className="num">{num(selected.validVotes)}</td><td className="num">100%</td><td className="num">{num(selected.allocatedSeats)}</td></tr></tfoot>
        </table>
      </div>
      <MoreRows label="lists" expanded={all} toggle={setAll} count={selected.allocations.length} />
      {selected.name === 'Northern Ireland' && <p className="lab-note">Northern Ireland allocates its 18 seats separately from Great Britain.</p>}
      <SeatAwards region={selected} key={region} />
      <button className="link" onClick={() => change('UK')}><ArrowLeft /> All regions</button>
    </>}
  </section>;
}

export function Allocation({ model, region, onRegion, guide }) {
  return <div className={'allocation-layout' + (guide ? ' one' : '')}>
    {guide !== 'region' && <NationalAllocation model={model} />}
    {guide !== 'national' && <RegionalAllocation model={model} region={region} onRegion={onRegion} />}
  </div>;
}
