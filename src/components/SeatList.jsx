import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ArrowLeftRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { ORDER, metricText, partyShare } from '../lib/explorer';
import { num, pct, pctAdaptive } from '../lib/analysis';
import { PartyDot } from './ExplorerFilters';
import { ElectionPicker, ViewSwitch } from './Workspace';
import { EmptyMatches } from './Overview';
import { MapLayerPicker } from './AtlasMap';

export default function SeatList({ seats, matches, election, elections, onElection, state, update, select, search,
  clear, modes, setView, selectedIds, onSelection, onCompare, projected, page, setPage }) {
  const [size, setSize] = useState(25);
  const { filters, mode } = state;
  const { order = 'name', desc, support } = filters;
  const layer = modes.find((item) => item.id === mode);
  const candidateSearch = search.kind === 'candidates';
  const showWinner = election.candidateDataGranularity !== 'party-aggregate';
  const available = !onCompare ? [] : selectedIds.map((id) => seats.find((s) => s.id === id)).filter(Boolean);
  const layerKey = ({ winner: 'partyGroup', share: 'winnerShare', turnout: 'turnout', majority: 'majority' })[mode] || 'metric';
  const columns = [...new Set(['name', layerKey, 'partyGroup',
    ...(support ? ['support'] : []),
    ...(layer?.metric || mode === 'swing' ? ['metric'] : []),
    ...(showWinner ? ['member'] : []),
    ...(election.marginDataAvailable === false ? [] : ['majority', 'majorityShare']),
    'winnerShare', 'turnout', 'validVotes', 'electorate', 'region'])];
  const labels = { ...ORDER, metric: layer?.label, support: support + ' share', member: projected ? 'Projected winner' : 'Elected candidate' };
  const sort = (key) => update({ filters: { ...filters, order: key,
    desc: order === key ? desc ? '' : '1' : ['name', 'partyGroup', 'member', 'region', 'majority', 'majorityShare'].includes(key) ? '' : '1' } });
  const pages = Math.max(1, Math.ceil(matches.length / size));
  const position = Math.min(pages - 1, page);
  const first = position * size;
  const visible = matches.slice(first, first + size);
  const toggle = (id) => onSelection(selectedIds.includes(id) ? selectedIds.filter((seat) => seat !== id) : [...selectedIds, id].slice(0, 5));
  const field = (seat, key) => {
    switch (key) {
      case 'name': return <button className="seat-link" onClick={() => select(seat)}>
        {seat.name}<small>{seat.gss || seat.areaCode || seat.id}</small>
        {candidateSearch && search.candidates.get(seat.id)?.map((person, i) => <span className="found-person" key={i}>
          {person.name}{person.party ? ' · ' + person.party : ''}{Number.isFinite(person.votes) ? ' · ' + num(person.votes) + ' votes' : ''}
        </span>)}
      </button>;
      case 'partyGroup': return <span className="party-text"><PartyDot party={seat.partyGroup} colour={seat.colour} />{seat.partyGroup}</span>;
      case 'metric': return metricText(seat, mode, layer?.metric);
      case 'support': return pctAdaptive(partyShare(seat, support));
      case 'turnout': return pct(seat.turnout);
      case 'majorityShare': case 'winnerShare': return pctAdaptive(seat[key]);
      case 'member': case 'region': return seat[key] || '—';
      default: return num(seat[key]);
    }
  };
  return <section className="seat-table">
    <div className="table-bar">
      <ViewSwitch tab="list" onChange={setView} />
      <h1><ElectionPicker election={election} elections={elections} onChange={onElection} heading /></h1>
      <MapLayerPicker mode={mode} modes={modes} onMode={(value) => update({ mode: value, filters: order === 'metric' ? { ...filters, order: 'name', desc: '' } : filters })} />
    </div>
    {!matches.length ? <EmptyMatches clear={clear} /> : <>
      <div className="selection-bar">
        <strong role="status">{num(matches.length)} {matches.length === 1 ? 'seat' : 'seats'}</strong>
        {!onCompare ? <span className="hint">{projected ? 'Showing an illustrative 2024 scenario.' : 'No other election uses these boundaries. Compare party totals in Compare.'}</span> : !available.length ? <span className="hint">Select up to five seats to compare across elections.</span> :
          <div className="chosen-seats">
            {available.map((seat) => <button key={seat.id} aria-label={'Remove ' + seat.name} onClick={() => toggle(seat.id)}>{seat.name}<X /></button>)}
            <button className="link" onClick={() => onSelection([])}>Clear selection</button>
          </div>}
        {available.length > 0 && <button className="btn primary" onClick={() => onCompare(available.map((s) => s.id))}>
          <ArrowLeftRight /> Compare ({available.length})</button>}
      </div>
      <div className="table-scroll" role="region" aria-label="Constituency results" tabIndex="0" key={position}>
        <table className={onCompare ? "data-table" : "data-table no-select"}>
          <caption className="sr-only">{election.label} {projected ? 'scenario illustration' : election.isNotional ? 'estimated results' : 'declared results'}</caption>
          <thead><tr>
            {onCompare && <th scope="col" className="check"><span className="sr-only">Select</span></th>}
            {columns.map((key) => <th scope="col" key={key} className={'col-' + key}
              aria-sort={key === order ? desc ? 'descending' : 'ascending' : undefined}>
              <button onClick={() => sort(key)}>{labels[key]}
                {key === order ? desc ? <ArrowDown /> : <ArrowUp /> : <ArrowUpDown />}</button>
            </th>)}
          </tr></thead>
          <tbody>{visible.map((seat) => {
            const checked = onCompare && selectedIds.includes(seat.id);
            return <tr key={seat.id} className={checked ? 'checked' : ''}>
              {onCompare && <td className="check"><label><input type="checkbox" aria-label={'Select ' + seat.name} checked={checked}
                disabled={!checked && available.length === 5} onChange={() => toggle(seat.id)} /></label></td>}
              {columns.map((key) => <td key={key} className={'col-' + key}>{field(seat, key)}</td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <div className="pagination">
        <span>{first + 1}–{first + visible.length} of {num(matches.length)}</span>
        <label>Rows<select value={size} onChange={(e) => { setPage(0); setSize(+e.target.value); }}>
          {[25, 50, 100, 250].map((n) => <option key={n}>{n}</option>)}</select></label>
        <button className="icon-btn" disabled={!position} onClick={() => setPage(position - 1)} aria-label="Previous page"><ChevronLeft /></button>
        <label><span className="sr-only">Page</span><select value={position + 1} onChange={(e) => setPage(+e.target.value - 1)}>
          {Array.from({ length: pages }, (_, i) => <option key={i + 1}>{i + 1}</option>)}
        </select></label>
        <button className="icon-btn" disabled={position + 1 >= pages} onClick={() => setPage(position + 1)} aria-label="Next page"><ChevronRight /></button>
      </div>
    </>}
  </section>;
}
