import React, { useId, useMemo, useRef, useState, useEffect } from 'react';
import { ArrowRight, ChevronDown, Flag, MapPin, Search, SlidersHorizontal, X } from 'lucide-react';
import { OUTCOMES, partyInk, readExplorerFilters, searchSeats, selectSeats } from '../lib/explorer';
import { Dialog, useDismiss } from './Workspace';
import { num, pct } from '../lib/analysis';

const GROUPS = [
  ['outcome'], ['minVotes', 'maxVotes'], ['minTurnout', 'maxTurnout'],
  ['support', 'minShare', 'maxShare'], ['measure', 'minimum', 'maximum'],
];

export function removeRanges(filters) {
  const { order, desc, searchIn } = filters;
  return readExplorerFilters({ order, desc, searchIn });
}

export function PartyDot({ party, colour }) {
  return <span className="party-dot" style={{ backgroundColor: partyInk(party, colour) }} aria-hidden="true" />;
}

function FindSeat({ state, search, matches, select, setView, update, hasNames }) {
  const { query, filters } = state;
  const root = useRef(null);
  const input = useRef(null);
  const [open, setOpen] = useState(false);
  const [focusIndex, setFocus] = useState(-1);
  const id = useId();
  const expanded = Boolean(open && query.trim());
  const preview = matches.slice(0, 6);
  useDismiss(root, open, () => setOpen(false));
  useEffect(() => {
    const key = (e) => {
      if (document.querySelector('dialog[open]')) return;
      if ((e.key === '/' && !e.target.closest('textarea,input,select,[contenteditable]'))
        || (e.key === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  function setQuery(next, field = filters.searchIn) {
    update({ query: next, filters: { ...filters, searchIn: next ? field : '' } });
    setOpen(Boolean(next));
    setFocus(-1);
  }
  function choose(seat) {
    setOpen(false);
    setFocus(-1);
    if (seat) select(seat);
    else setView('list');
  }
  const keys = (e) => {
    if (e.key === 'Escape') {
      // The first Escape closes the suggestions. The next clears the field.
      if (expanded) e.preventDefault();
      setOpen(false);
      setFocus(-1);
    } else if (e.key === 'Enter' && query.trim()) {
      e.preventDefault();
      choose(preview[focusIndex] || (matches.length === 1 ? matches[0] : null));
    } else if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      setOpen(true);
      setFocus(e.key === 'ArrowDown' ? Math.min(preview.length - 1, focusIndex + 1) : Math.max(-1, focusIndex - 1));
    }
  };
  return <div className="find-seat" ref={root}>
    <div className="search-box"><Search size={19} />
      <input ref={input} type="search" role="combobox" aria-expanded={expanded} aria-haspopup="listbox" aria-autocomplete="list"
        aria-controls={expanded ? id : undefined} aria-activedescendant={expanded && preview[focusIndex] ? id + focusIndex : undefined}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={keys} value={query}
        onChange={(e) => setQuery(e.target.value)} spellCheck={false} autoComplete="off" maxLength="160"
        placeholder={hasNames ? 'Seat, candidate or code' : 'Seat or code'}
        aria-label={hasNames ? 'Search constituencies, candidates or codes' : 'Search constituencies or codes'} />
      {query ? <button className="icon-btn" aria-label="Clear search" onClick={() => { setQuery(''); input.current?.focus(); }}><X /></button>
        : <kbd>/</kbd>}
    </div>
    {expanded && <div className="popover search-menu">
      {hasNames && (search.candidates.size > 0 || filters.searchIn) && <div className="search-fields" role="group" aria-label="Search for">
        {[['auto', 'Best match'], ['places', 'Seats'], ['candidates', 'Candidates']].map(([name, label]) =>
          <button key={name} aria-pressed={(filters.searchIn || 'auto') === name}
            onClick={() => { setQuery(query, name); input.current?.focus(); }}>{label}</button>)}
      </div>}
      <p className="hint" role="status">{!matches.length ? 'No seats found. Check the spelling or clear a filter.'
        : num(matches.length) + (matches.length === 1 ? ' seat' : ' seats')
          + (search.kind === 'candidates' ? ' with matching candidates' : ' found')}</p>
      <div role="listbox" id={id} aria-label="Search results">
        {preview.map((seat, i) => <button key={seat.id} id={id + i} role="option" tabIndex="-1"
          aria-selected={focusIndex === i} onClick={() => choose(seat)}>
          <PartyDot party={seat.partyGroup} colour={seat.colour} />
          <span><strong>{seat.name}</strong><small>{search.kind === 'candidates'
            ? search.candidates.get(seat.id)?.map((person) => person.name).join(', ')
            : [seat.region, seat.partyGroup].filter(Boolean).join(' · ')}</small></span><ArrowRight />
        </button>)}
      </div>
      {matches.length > 0 && <button className="link view-all" onClick={() => choose(null)}>View in table <ArrowRight /></button>}
    </div>}
  </div>;
}

function Range({ label, values, from, to, set, max, disabled = false }) {
  return <fieldset className="filter-range" disabled={disabled}>
    <legend>{label}</legend>
    <div>{[[from, 'Minimum'], [to, 'Maximum']].map(([key, name]) =>
      <input key={key} aria-label={name + ' ' + label.toLowerCase()} placeholder={name} type="number"
        min="0" step={max === 100 ? 'any' : '1'} max={max || 99999999}
        value={values[key] || ''} onChange={(e) => set(key, e.target.value)} />)}</div>
  </fieldset>;
}

function MoreFilters({ seats, index, state, parties, metrics, update, close, canFilterWins, canFilterVotes }) {
  const [draft, setDraft] = useState(state.filters);
  const set = (key, value) => setDraft((previous) => ({
    ...previous, [key]: value,
    ...(key === 'support' ? { minShare: '', maxShare: '' } : {}),
    ...(key === 'measure' ? { minimum: '', maximum: '' } : {}),
  }));
  const metric = metrics.find((item) => item.seatKey === draft.measure);
  const cleaned = readExplorerFilters(draft);
  const count = useMemo(() => selectSeats(seats, {
    ...state, search: searchSeats(index, state.query, draft.searchIn), filters: readExplorerFilters(draft), metric,
  }).length, [seats, index, state, draft, metric]);
  const invalid = GROUPS.some((group) => {
    const [low, high] = group.slice(-2);
    return draft[low] && draft[high] && +draft[low] > +draft[high];
  });
  const rangeProps = { set, values: draft };
  return <Dialog title="Filter constituencies" onClose={close} className="filter-dialog">
    <form onSubmit={(e) => {
      e.preventDefault();
      if (invalid) return;
      update({ filters: cleaned, ...(metric ? { mode: 'census:' + metric.seatKey } : {}) });
      close();
    }}>
      <div className="filter-body">
        {canFilterWins && <fieldset><legend>Outcome</legend>
          <div className="choice-row">{Object.entries({ '': 'All results', ...OUTCOMES }).map(([value, label]) =>
            <button type="button" key={value} onClick={() => set('outcome', value)}
              aria-pressed={(draft.outcome || '') === value}>{label}</button>)}</div>
        </fieldset>}
        {canFilterVotes && <Range {...rangeProps} label="Majority in votes" from="minVotes" to="maxVotes" />}
        <Range {...rangeProps} label="Turnout (%)" from="minTurnout" to="maxTurnout" max={100} />
        <label>Party on the ballot<select value={draft.support || ''} onChange={(e) => set('support', e.target.value)}>
          <option value="">Any party</option>
          {parties.map(({ party }) => <option key={party}>{party}</option>)}
        </select></label>
        {draft.support && <Range {...rangeProps} label="Party vote share (%)" from="minShare" to="maxShare" max={100} />}
        {metrics.length > 0 && <label>Census measure<select value={draft.measure || ''} onChange={(e) => set('measure', e.target.value)}>
          <option value="">Any measure</option>
          {metrics.map((item) => <option key={item.seatKey} value={item.seatKey}>{item.label}</option>)}
        </select></label>}
        {metric && <>
          <Range {...rangeProps} label={metric.unit === 'people' ? 'Residents' : 'Census share (%)'}
            from="minimum" to="maximum" max={metric.unit === 'people' ? undefined : 100} />
          <p className="hint">{metric.hint} · {metric.seats} seats covered</p>
        </>}
        <p className="hint">Both limits are inclusive. Seats without a reported value for a selected measure are excluded.</p>
        {invalid && <p className="boundary-warning" role="alert">Each maximum must be at least its minimum.</p>}
      </div>
      <footer>
        <button type="button" className="link" onClick={() => setDraft(removeRanges(state.filters))}>Reset filters</button>
        <button className="btn primary" disabled={invalid} type="submit" aria-live="polite">
          Show {num(count)} {count === 1 ? 'seat' : 'seats'}</button>
      </footer>
    </form>
  </Dialog>;
}

function Select({ label, value, options, onChange, icon: Icon, placeholder }) {
  return <label className={'filter-select btn' + (value ? ' selected' : '')}>
    <Icon /><span>{value || placeholder}</span><ChevronDown />
    <select aria-label={label} value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options.map((item) => <option key={item}>{item}</option>)}
    </select>
  </label>;
}

export function activeRanges(filters, metric) {
  const { minVotes, maxVotes, minTurnout, maxTurnout, support, minShare, maxShare, minimum, maximum } = filters;
  const range = (from, to, unit = '%') => (from ? (to ? num(+from) + '–' + num(+to) : '≥ ' + num(+from))
    : to ? '≤ ' + num(+to) : '') + (from || to ? unit : '');
  return [
    OUTCOMES[filters.outcome], (minVotes || maxVotes) && 'Majority ' + range(minVotes, maxVotes, ' votes'),
    (minTurnout || maxTurnout) && 'Turnout ' + range(minTurnout, maxTurnout),
    support && support + ' ' + range(minShare, maxShare),
    metric && metric.label + ' ' + range(minimum, maximum, metric.unit === 'people' ? '' : '%'),
  ];
}

export default function ExplorerFilters({ seats, index, state, update, clear, select, setView, matches, search, election,
  results, metrics, metric, children }) {
  const [advanced, setAdvanced] = useState(false);
  const { filters, party, region } = state;
  const groups = activeRanges(filters, metric);
  const regions = useMemo(() => [...new Set(seats.flatMap((seat) => [seat.region, seat.country]).filter(Boolean))].sort(), [seats]);
  const active = groups.filter(Boolean).length;
  const hasNames = election.candidateDataGranularity !== 'party-aggregate';
  return <div className="explore-bar">
    <div className="filter-toolbar">
      <FindSeat {...{ state, update, search, matches, select, setView, hasNames }} />
      <div className="quick-filters">
        <Select label="Country or region" placeholder="All regions" icon={MapPin} value={region} options={regions}
          onChange={(value) => update({ region: value })} />
        <Select label="Winning party" placeholder="All parties" icon={Flag} value={party}
          options={results.parties.filter((row) => row.seats).map((row) => row.party)} onChange={(value) => update({ party: value })} />
        <button className={'btn' + (active ? ' selected' : '')} onClick={() => setAdvanced(true)}>
          <SlidersHorizontal />Filters{active > 0 && <b>{active}</b>}</button>
      </div>
      {children}
    </div>
    {(active > 0 || region || party || filters.searchIn) && <div className="active-filters">
      <strong aria-live="polite">{num(matches.length)} of {num(seats.length)} seats</strong>
      {filters.searchIn && <button onClick={() => update({ filters: { ...filters, searchIn: '' } })}>
        {filters.searchIn === 'places' ? 'Seats only' : 'Candidates only'} <X /></button>}
      {groups.map((label, i) => label && <button key={i} onClick={() => {
        const next = { ...filters };
        GROUPS[i].forEach((key) => delete next[key]);
        update({ filters: next });
      }}>{label}<X /></button>)}
      <button className="link" onClick={clear}>Clear all</button>
    </div>}
    {advanced && <MoreFilters {...{ seats, index, state, update, metrics }} parties={results.parties} close={() => setAdvanced(false)}
      canFilterWins={seats.some((seat) => OUTCOMES[seat.resultType])}
      canFilterVotes={election.marginDataAvailable !== false} />}
  </div>;
}
