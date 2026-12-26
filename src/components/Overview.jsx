import React, { useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Landmark, MapPin, SearchX, X } from 'lucide-react';
import { num, pct, pctAdaptive } from '../lib/analysis';
import { electionDate, partyInk } from '../lib/explorer';
import { ElectionPicker } from './Workspace';
import { PartyDot } from './ExplorerFilters';

// A fixed seating order keeps party blocks in the same part of the chart when
// the user changes election. The positions do not represent physical benches.
const ENDS = ['Labour', 'Green', 'Plaid Cymru', 'Sinn Féin', 'Scottish National', 'Liberal Democrats'];
const RIGHT = ['Reform UK', 'Conservative'];
const order = (party) => ENDS.includes(party) ? ENDS.indexOf(party)
  : RIGHT.includes(party) ? 20 + RIGHT.indexOf(party) : 10;

export function seatDots(total) {
  if (!total) return [];
  const rows = Math.max(1, Math.round(Math.sqrt(total * .29)));
  const radii = Array.from({ length: rows }, (_, i) => 154 - i * 96 / rows);
  const sum = radii.reduce((a, b) => a + b, 0);
  let running = 0;
  let used = 0;
  // Rounding cumulative counts gives exactly one dot per returned seat.
  return radii.flatMap((radius) => {
    running += radius;
    const count = Math.round(running / sum * total) - used;
    used += count;
    const step = Math.PI / count;
    return Array.from({ length: count }, (_, i) => {
      const angle = step * (i + .5);
      return { angle, radius, x: 164 - radius * Math.cos(angle), y: 162 - radius * Math.sin(angle),
        r: Math.min(8, .418 * Math.min(96 / rows, step * radius)) };
    });
  }).sort((a, b) => a.angle - b.angle || b.radius - a.radius);
}

export function Parliament({ results, highlight }) {
  const { parties, total } = results;
  const seats = useMemo(() => {
    const blocks = [...parties].filter((p) => p.seats).sort((a, b) => order(a.party) - order(b.party))
      .flatMap((row) => Array(row.seats).fill(row));
    return seatDots(total).map((dot, i) => ({ ...dot, ...blocks[i] }));
  }, [parties, total]);
  const selected = highlight && parties.find((p) => p.party === highlight);
  return <figure className="parliament" aria-label={num(total) + ' seats by winning party'}>
    <svg viewBox="0 0 328 166" aria-hidden="true">
      {seats.map(({ x, y, r, colour, party }, i) => <circle key={i} cx={x} cy={y} r={r}
        fill={selected && party !== selected.party ? '#dfe6ec' : colour} />)}
    </svg>
    <div><strong>{num(selected ? selected.seats : total)}</strong>
      <span>{(selected ? selected.seats : total) === 1 ? 'seat' : 'seats'}</span></div>
  </figure>;
}

function RegionRows({ seats, region, update }) {
  const counts = new Map();
  seats.forEach((seat) => counts.set(seat.region, (counts.get(seat.region) || 0) + 1));
  const rows = [...counts].sort((a, b) => b[1] - a[1]);
  return <div className="result-rows">
    <div className="results-key"><span>Region</span><span>Seats</span><span>Share</span></div>
    {rows.map(([name, count]) => <button className="result-row" key={name} aria-pressed={name === region}
      onClick={() => update({ region: name === region ? '' : name })}>
      <span>{name}</span><b>{num(count)}</b><span>{pct(count / seats.length)}</span>
    </button>)}
  </div>;
}

function PartyRows({ results, votes, onHighlight, state, update, expanded, setExpanded }) {
  const { parties } = results;
  const rows = votes ? [...parties].sort((a, b) => b.votes - a.votes) : parties.filter((p) => p.seats);
  const column = votes ? 'votes' : 'seats';
  const shown = expanded ? rows : rows.slice(0, 8);
  return <div className={'result-rows' + (votes ? ' by-votes' : '')} onMouseLeave={() => onHighlight('')}>
    <div className="results-key"><span>Party</span><span>{votes ? 'Votes' : 'Seats'}</span><span>Vote share</span></div>
    {shown.map(({ party, colour, seats, votes: count, share }) => {
      const active = votes ? party === state.filters.support : party === state.party;
      const description = votes ? 'Filter by party on ballot' : 'Filter by winning party';
      return <button type="button" key={party} className="result-row" aria-pressed={active} title={description + ' · ' + party}
        onMouseEnter={() => onHighlight(votes ? '' : party)}
        onFocus={() => onHighlight(votes ? '' : party)} onBlur={() => onHighlight('')}
        onClick={() => {
          onHighlight('');
          update(votes ? { filters: { ...state.filters, support: active ? '' : party, minShare: '', maxShare: '' } }
            : { party: active ? '' : party });
        }}>
        <span><PartyDot {...{ party, colour }} />{party}</span>
        <b>{!votes && <span className="result-bar"><i style={{ width: 100 * seats / rows[0][column] + '%', background: colour }} /></span>}
          {num(votes ? Math.round(count) : seats)}</b>
        <span>{share && share < .001 ? '<0.1%' : pct(share)}</span>
      </button>;
    })}
    {rows.length > 8 && <button className="link more-rows" onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Show fewer parties' : 'Show all ' + rows.length + ' parties'} <ChevronDown className={expanded ? 'turn' : ''} />
    </button>}
  </div>;
}

export function SeatMatches({ matches, select, setView, search, limit = 4, label = 'Matching seats', showMargin = false }) {
  return <div className="seat-matches">
    <div className="between"><h2 className="compact-heading">{label}</h2><button className="link" onClick={() => setView('list')}>View table <ArrowRight /></button></div>
    {matches.slice(0, limit).map((seat) => <button key={seat.id} className="seat-match" onClick={() => select(seat)}>
      <PartyDot party={seat.partyGroup} colour={seat.colour} /><span>{seat.name}
        {search?.kind === 'candidates' && <small>{search.candidates.get(seat.id)?.map((person) => person.name).join(', ')}</small>}</span>
      {showMargin && <small>{num(seat.majority)} votes</small>}<ChevronRight />
    </button>)}
  </div>;
}

export function EmptyMatches({ clear }) {
  return <div className="empty-state"><SearchX size={30} /><h2 className="compact-heading">No matching seats</h2>
    <p>Try a shorter search or remove a filter.</p>
    <button className="btn" onClick={clear}>Clear search and filters</button></div>;
}

export default function Overview({ election, elections, onElection, results, seats, state, update, clear, projected,
  search, onHighlight, highlight, select, setView, scoped, onSources }) {
  const [section, setSection] = useState('Seats');
  const [expanded, setExpanded] = useState(false);
  const closest = useMemo(() => seats.filter((seat) => Number.isFinite(seat.majority))
    .sort((a, b) => a.majority - b.majority), [seats]);
  const { region, party } = state;
  return <section className="overview">
    <h1><ElectionPicker election={election} elections={elections} onChange={onElection} heading /></h1>
    <div className="election-meta"><span>{electionDate(election)}</span><span>{region || 'United Kingdom'}</span></div>
    {projected && <p className="note">Scenario results use the 2024 electorate and turnout. Projected vote totals are rounded.</p>}
    {!projected && election.isNotional && <p className="note">Estimated 2019 votes on 2024 boundaries. This dataset reports party totals.</p>}
    {election.marginDataAvailable === false && <p className="note">Party groups only. The source omits candidate names and winning margins.</p>}
    {results.total ? <>
      {scoped && <SeatMatches matches={seats} {...{ select, setView, search }} label={num(results.total) + (results.total === 1 ? ' seat' : ' seats')} />}
      <Parliament results={results} highlight={highlight} />
      <dl className="election-figures">
        <div><dt>Turnout</dt><dd>{pct(results.turnout)}</dd></div>
        <div><dt>Valid votes</dt><dd>{num(results.votes)}</dd></div>
        <div><dt>Electorate</dt><dd>{num(results.electorate)}</dd></div>
      </dl>
      <div className="summary-switch" role="group" aria-label="Break down results by">
        {['Seats', 'Votes', 'Regions'].map((name) => <button key={name} aria-pressed={name === section}
          onClick={() => { onHighlight(''); setSection(name); setExpanded(false); }}>{name}</button>)}
      </div>
      {section === 'Regions' ? <RegionRows {...{ seats, region, update }} /> :
        <PartyRows votes={section === 'Votes'} {...{ results, onHighlight, state, update, expanded, setExpanded }} />}
      {region && <button className="link" onClick={() => update({ region: '' })}>Clear region filter <X /></button>}
      {party && <button className="link" onClick={() => update({ party: '' })}>Clear party filter <X /></button>}
      {closest.length > 0 && <SeatMatches matches={closest} select={select} label="Closest results" showMargin
        setView={() => { update({ filters: { ...state.filters, order: 'majority', desc: '' } }); setView('list'); }} />}
      <button className="link source-jump" onClick={onSources}><Landmark /> Sources and methodology <ArrowRight /></button>
    </> : <EmptyMatches clear={clear} />}
  </section>;
}
