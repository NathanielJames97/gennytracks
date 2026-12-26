import { publicResearchUrl } from '../lib/share';
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Bookmark, ChartColumn, Download, FileText, ImageDown, Plus, Table2, X } from 'lucide-react';
import { num, pct, pp } from '../lib/analysis';
import { COMPARISON_SORTS, regionName } from '../lib/comparison';
import { downloadComparisonPng } from '../lib/comparison-png';
import { addResearchPlace, downloadNewsroomPack, removeResearchPlace, makeNewsroomPack } from '../lib/research-workspace';
import { matchesWords, partyInk } from '../lib/explorer';
import { PartyDot } from './ExplorerFilters';
import CohortPanel from './CohortPanel';

const shortName = (item) => item.label.split(' · ')[0];
const signed = (value) => Number.isFinite(value) ? (value > 0 ? '+' : '') + num(value) : '—';
const movement = (value) => Number.isFinite(value) ? pp(value) + ' pp' : '—';
const PAGE_SIZE = 25;

function PartyBalance({ election, comparison, model, votes, setVotes }) {
  const [showAll, setShowAll] = useState(false);
  const main = model.parties.filter((row) => row.selected || row.previous || Math.max(row.selectedShare || 0, row.previousShare || 0) >= .002);
  const displayed = showAll ? model.parties : main;
  const delta = (row) => votes ? row.shareDelta : row.selected - row.previous;
  const max = Math.max(.0001, ...displayed.map((row) => Math.abs(delta(row) || 0)));
  return <section className="party-balance">
    <div className="between">
      <h2>Party balance</h2>
      <div className="choice-row" role="group" aria-label="Party measure">
        <button aria-pressed={!votes} onClick={() => setVotes(false)}>Seats</button>
        <button aria-pressed={votes} onClick={() => setVotes(true)}>Vote share</button>
      </div>
    </div>
    <div className="compare-table-wrap">
      <table>
        <caption className="sr-only">Party totals and changes from {comparison.label} to {election.label}</caption>
        <thead><tr><th scope="col">Party</th>
          <th className="num" scope="col" title={comparison.label}>{shortName(comparison)}</th>
          <th className="num" scope="col" title={election.label}>{shortName(election)}</th>
          <th className="num" scope="col">Change</th>
        </tr></thead>
        <tbody>{displayed.map((row) => <tr key={row.party}>
          <th scope="row"><span className="party-label"><PartyDot party={row.party} colour={row.colour} />{row.party}</span></th>
          <td className="num">{votes ? pct(row.previousShare) : num(row.previous)}</td>
          <td className="num">{votes ? pct(row.selectedShare) : num(row.selected)}</td>
          <td className="num"><span className="delta-row">
            <span className="delta-track" aria-hidden="true">
              <span style={{ width: Math.abs(delta(row) || 0) / max * 50 + '%', [delta(row) < 0 ? 'right' : 'left']: '50%',
                backgroundColor: partyInk(row.party, row.colour) }} />
            </span>
            {votes ? movement(row.shareDelta) : signed(delta(row))}
          </span></td>
        </tr>)}</tbody>
      </table>
    </div>
    {model.parties.length > main.length && <button className="link" onClick={() => setShowAll(!showAll)}>
      {showAll ? 'Show major parties' : 'Show all ' + model.parties.length + ' parties'}</button>}
    <p className="hint">{votes ? 'Share uses all valid votes in the area. Change is in percentage points (pp).' :
      'Change counts seats gained or lost overall.'} Grouped categories follow the source.</p>
  </section>;
}

function Figures({ model, election, comparison, onChanges }) {
  return <dl className="comparison-figures">
    {model.sameBoundaries ? <>
      <div><dt>Matched seats</dt><dd>{num(model.pairs.length)}</dd></div>
      <div><dt>Winner changes</dt><dd><button onClick={onChanges}>{num(model.changed)} <ArrowRight /></button></dd></div>
      <div><dt>Mean turnout change</dt><dd>{movement(model.turnout.value)}</dd><dd><small>{num(model.turnout.count)} with data</small></dd></div>
      <div><dt>Mean majority change</dt><dd>{model.majority.count ? signed(Math.round(model.majority.value)) + ' votes' : '—'}</dd>
        <dd><small>{num(model.majority.count)} with data</small></dd></div>
    </> : <>
      <div><dt>{shortName(comparison)} seats</dt><dd>{num(model.previous.length)}</dd></div>
      <div><dt>{shortName(election)} seats</dt><dd>{num(model.current.length)}</dd></div>
    </>}
  </dl>;
}

function PairTable({ election, comparison, pairs, onSelectSeat, selected, toggle, briefing = false }) {
  return <div className="compare-table-wrap">
    <table className="pair-table">
      <caption className="sr-only">{briefing ? 'Selected briefing constituencies' : 'Matched constituencies'} with winners, majorities and turnout</caption>
      <thead><tr>
        <th scope="col">{briefing ? <span className="sr-only">Remove</span> : 'Add'}</th>
        <th scope="col">Constituency</th>
        <th scope="col">{shortName(comparison)}</th><th scope="col">{shortName(election)}</th>
        <th scope="col" className="num">Majority <span>in votes</span></th>
        <th scope="col" className="num">Turnout</th>
        <th scope="col" className="num">Turnout change</th>
      </tr></thead>
      <tbody>{pairs.map(({ current, previous, changed, turnoutDelta }) => {
        const checked = selected.includes(current.id);
        return <tr key={current.id} className={checked && !briefing ? 'picked' : ''}>
          <td>{briefing ? <button className="icon-btn" onClick={() => toggle(current.id)} aria-label={'Remove ' + current.name}><X /></button> :
            <input type="checkbox" checked={checked} disabled={!checked && selected.length >= 5} onChange={() => toggle(current.id)}
              aria-label={'Include ' + current.name + ' in briefing'} />}</td>
          <th scope="row"><button className="link" onClick={() => onSelectSeat(current)}>{current.name}</button>
            <small>{regionName(current)} · {current.gss || current.id}</small></th>
          <td data-label={shortName(comparison)}><span className="party-label"><PartyDot party={previous.partyGroup} colour={previous.colour} />{previous.partyGroup || 'Unreported'}</span>
            <small>{pct(previous.winnerShare)}</small></td>
          <td data-label={shortName(election)}><span className="party-label"><PartyDot party={current.partyGroup} colour={current.colour} />{current.partyGroup || 'Unreported'}</span>
            <small>{pct(current.winnerShare)} · {changed ? 'Changed' : 'Held'}</small></td>
          <td className="num" data-label="Majority">{num(previous.majority)} → {num(current.majority)}</td>
          <td className="num" data-label="Turnout">{pct(previous.turnout)} → {pct(current.turnout)}</td>
          <td className="num" data-label="Turnout change">{movement(turnoutDelta)}</td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function MatchedSeats({ table, total, filters, update, onBrief }) {
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [filters, table.election.id, table.comparison.id]);
  const count = table.pairs.length;
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const active = Math.min(page, pages - 1);
  const go = (next) => {
    setPage(next);
    document.getElementById('matched-heading')?.scrollIntoView?.({ block: 'start' });
  };
  return <section className="matched-seats">
    <div className="comparison-filters">
      <label>Search matched seats
        <input type="search" maxLength={250} placeholder="Constituency, code or winning party" value={filters.query}
          onChange={(event) => update({ query: event.target.value })} />
      </label>
      <label>Order
        <select value={filters.sort} onChange={(event) => update({ sort: event.target.value })}>
          {Object.entries(COMPARISON_SORTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="comparison-check"><input type="checkbox" checked={filters.changesOnly}
        onChange={(event) => update({ changesOnly: event.target.checked })} />Winner changes only</label>
    </div>
    <div className="between" id="matched-heading">
      <p role="status"><strong>{num(count)} of {num(total)}</strong> matched seats</p>
      <button className="btn" onClick={onBrief}><FileText />Briefing · {table.selected.length} of 5</button>
    </div>
    {count ? <PairTable {...table} pairs={table.pairs.slice(active * PAGE_SIZE, (active + 1) * PAGE_SIZE)} /> :
      <div className="empty-results"><h3>No matching seats</h3>
        <button className="link" onClick={() => update({ changesOnly: false, query: '', area: '' })}>Clear comparison filters</button></div>}
    {pages > 1 && <nav className="comparison-pagination" aria-label="Comparison seat pages">
      <button className="btn" disabled={!active} onClick={() => go(active - 1)}>Previous</button>
      <span>Page {active + 1} of {pages}</span>
      <button className="btn" disabled={active + 1 >= pages} onClick={() => go(active + 1)}>Next</button>
    </nav>}
  </section>;
}

const FIELDS = [
  ['headline', 'Working headline', 'A short title for the comparison'],
  ['question', 'Research question', 'What changed between these results, and where?'],
  ['angle', 'Proposed interpretation', 'What might explain the pattern?'],
  ['verificationNotes', 'Figures and source checks', 'What still needs checking before publication?'],
  ['caption', 'Chart caption', 'Summarise the finding.'],
  ['altText', 'Chart alternative text', 'Describe the main pattern for someone who cannot see the chart.'],
];

function Briefing({ table, allPairs, storyDraft = {}, onStoryDraftChange, onBrowse, manifest, researchRelease,
  sources, polls, pollingData, privateMode, onSaveBrief }) {
  const [query, setQuery] = useState('');
  const { election, comparison, pairs, selected, toggle } = table;
  const ready = Boolean(researchRelease?.releaseId && /^[a-f0-9]{64}$/.test(researchRelease.contentHash || ''));
  const matches = useMemo(() => !query.trim() ? [] : allPairs.filter(({ current }) =>
    !selected.includes(current.id) && [current.name, current.gss, current.areaCode, current.id]
      .some((value) => value && matchesWords(value, query))).slice(0, 8), [query, allPairs, selected]);
  const draft = Object.fromEntries(FIELDS.map(([key]) => [key, storyDraft[key] || '']));
  const pack = () => makeNewsroomPack({
    ...draft, pairs, election, comparison, polls, pollingProvider: pollingData?.provider,
    pollingUpdatedAt: pollingData?.updatedAt, sourceCatalog: sources, manifest, researchRelease,
    replayUrl: privateMode ? '' : publicResearchUrl(),
  });
  return <section className="briefing">
    <div className="briefing-top">
      <div>
        <h2>Selected constituencies</h2>
        <p role="status">{pairs.length} of 5 selected · {pairs.length < 2 ? 'Choose at least two for a brief.' : 'Ready to draft a brief.'}</p>
      </div>
      <div className="research-place-search">
        <label><span className="sr-only">Find a constituency</span>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape') setQuery(''); }}
            disabled={selected.length >= 5} placeholder={selected.length >= 5 ? 'Five constituencies selected' : 'Find a constituency or area code'} />
        </label>
        {query.trim() && <ul className="popover research-place-matches" aria-label="Matching constituencies to add">
          {matches.map(({ current }) => <li key={current.id}>
            <button onClick={() => { toggle(current.id); setQuery(''); }}><span>{current.name}
              <small>{regionName(current)} · {current.gss || current.id}</small></span><Plus />Add</button></li>)}
          {!matches.length && <li className="hint">No more matched constituencies found.</li>}
        </ul>}
      </div>
      <button className="btn" onClick={onBrowse}><Table2 />Browse seats</button>
    </div>
    {pairs.length > 0 && <PairTable {...table} briefing />}
    <div className="brief-editor">
      <div className="brief-fields">
        <h2>Write a brief</h2>
        <p className="hint">The download includes your draft, figures, sources and boundary notes. Public links leave out what you write here.</p>
        {FIELDS.map(([key, label, placeholder]) => {
          const field = { value: draft[key], placeholder, onChange: (event) => onStoryDraftChange({ ...draft, [key]: event.target.value }) };
          return <label key={key}>{label}{key === 'headline' ? <input maxLength={180} {...field} /> :
            <textarea rows="3" maxLength={1000} {...field} />}</label>;
        })}
      </div>
      <aside className="brief-preview" aria-label="Briefing preview">
        <h3>{draft.headline || election.label + ' versus ' + comparison.label}</h3>
        <p>{pairs.map(({ current }) => current.name).join(' · ') || 'No constituencies selected yet.'}</p>
        {FIELDS.slice(1).filter(([key]) => draft[key]).map(([key, label]) => <p key={key}><strong>{label}</strong><br />{draft[key]}</p>)}
        {onSaveBrief && <button className="btn" disabled={pairs.length < 2 || !ready} onClick={onSaveBrief}><Bookmark />Save briefing</button>}
        <button className="btn primary" disabled={pairs.length < 2 || !ready} onClick={() => downloadNewsroomPack(pack())}>
          <Download />Download sourced brief</button>
        <p className="hint">{ready ? 'Verified release · ' + researchRelease.releaseId :
          'A verified release is required to save or download this brief.'}</p>
        {pollingData?.provider && <details>
          <summary>Polling references</summary>
          <p>National voting intentions provide context only. Great Britain excludes Northern Ireland.</p>
          <p>{pollingData.provider.name} · updated {pollingData.updatedAt || 'date unavailable'}. {pollingData.provider.coverage}</p>
          <p>{pollingData.provider.averagePolicy}</p>
          <p>{[pollingData.provider.license, pollingData.provider.attribution].filter(Boolean).join(' · ')}</p>
          {pollingData.provider.sourceUrl && <a href={pollingData.provider.sourceUrl} target="_blank" rel="noreferrer">Method and source</a>}
        </details>}
      </aside>
    </div>
  </section>;
}

export default function ComparePanel({ election, comparison, comparisonSeats, model, pairs, allPairs = model?.pairs || [], maps,
  filters, onFilters, onSelectSeat, error, boundaries, comparisonBoundaries, boundarySets = [], sources = [],
  selectedPlaceIds = [], onSelectedPlaceIdsChange = () => {}, section, onSection, measure, onMeasure, researchRelease, ...briefProps }) {
  const [localMeasure, setLocalMeasure] = useState('seats');
  const votes = (measure || localMeasure) === 'votes';
  const setVotes = (useVotes) => (onMeasure || setLocalMeasure)(useVotes ? 'votes' : 'seats');
  const [localSection, setLocalSection] = useState('overview');
  const active = model.sameBoundaries ? section || localSection : 'overview';
  const show = onSection || setLocalSection;
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [cohortsVisited, setCohortsVisited] = useState(false);
  const selectedPairs = useMemo(() => selectedPlaceIds.map((id) => allPairs.find(({ current }) => current.id === id)).filter(Boolean),
    [allPairs, selectedPlaceIds]);
  const selected = selectedPairs.map(({ current }) => current.id);
  const toggle = (id) => onSelectedPlaceIdsChange(selected.includes(id) ? removeResearchPlace(selected, id) : addResearchPlace(selected, id));
  const table = { election, comparison, pairs, onSelectSeat, selected, toggle };
  const update = (patch) => onFilters({ ...filters, ...patch });
  if (error) return <p role="alert" className="boundary-warning">Comparison data could not be loaded. Choose another election or reload to retry.</p>;
  if (!comparison || !comparisonSeats) return <p className="hint" role="status">Loading comparison results…</p>;
  const exportPng = async () => {
    setBusy(true);
    setStatus('Preparing comparison PNG…');
    try {
      const overview = active === 'overview';
      await downloadComparisonPng({
        election, comparison, model, overview, votes, researchRelease, pairs: overview ? model.pairs : pairs,
        filters: overview ? { ...filters, changesOnly: false, query: '', sort: 'name' } : filters,
        boundaries, comparisonBoundaries, boundarySets, sources,
      });
      setStatus('Comparison PNG downloaded.');
    } catch (err) {
      setStatus('PNG export failed. ' + (err?.message || 'Try fewer seats.'));
    } finally {
      setBusy(false);
    }
  };
  return <section className="compare-panel">
    <div className="between compare-tabs">
      <div className="summary-switch" role="group" aria-label="Comparison view">
        <button aria-pressed={active === 'overview'} onClick={() => show('overview')}><ChartColumn />Overview</button>
        {model.sameBoundaries && <>
          <button aria-pressed={active === 'seats'} onClick={() => show('seats')}><Table2 />Matched seats</button>
          <button aria-pressed={active === 'brief'} onClick={() => show('brief')}><FileText />Briefing{selected.length ? ' (' + selected.length + ')' : ''}</button>
        </>}
      </div>
      {active !== 'brief' && <button className="link" disabled={busy || (active === 'seats' && !pairs.length)} onClick={exportPng}
        aria-label="Export comparison PNG" title={active === 'overview' ? 'Download a 16∶9 slide with both maps' : 'Download all filtered matched seats'}><ImageDown />{busy ? 'Preparing…' : 'Export PNG'}</button>}
    </div>
    {status && <p className="hint" role="status">{status}</p>}
    {!model.sameBoundaries && <p className="boundary-warning">Different constituency boundaries. Compare area totals only. Individual seats cannot be matched.</p>}
    <p className="comparison-direction">Change is {shortName(election)} minus {shortName(comparison)}.
      {(election.isNotional || comparison.isNotional) && ' The 2019 notional figures estimate party votes on 2024 boundaries.'}
      {' '}A dash means no value was reported.</p>
    {selectedPlaceIds.length > selected.length && model.sameBoundaries &&
      <p className="boundary-warning">{selectedPlaceIds.length - selected.length} selected seats could not be matched in this pair of elections.</p>}
    {active === 'overview' && <>
      <Figures {...{ model, election, comparison }} onChanges={() => { update({ changesOnly: true, query: '' }); show('seats'); }} />
      {model.sameBoundaries && <details className="cohort-disclosure" onToggle={event => { if (event.currentTarget.open) setCohortsVisited(true); }}>
        <summary>Compare custom seat groups</summary>
        {cohortsVisited && <CohortPanel election={election} baseline={comparison} pairs={allPairs} release={researchRelease} />}
      </details>}
      <div className="compare-overview">
        <PartyBalance {...{ model, election, comparison, votes, setVotes }} />
        {maps}
      </div>
    </>}
    {active === 'seats' && <MatchedSeats {...{ table, filters, update }} total={model.pairs.length} onBrief={() => show('brief')} />}
    {active === 'brief' && <Briefing {...briefProps} {...{ sources, allPairs, researchRelease }}
      table={{ ...table, pairs: selectedPairs }} onBrowse={() => show('seats')} />}
    <details className="comparison-sources">
      <summary>Sources and boundary sets</summary>
      {[election, comparison].map((item) => <div key={item.id}>
        <strong>{item.label}</strong> · {item.boundaryLabel || item.boundarySetId}
        {item.caveat && <p>{item.caveat}</p>}
        {item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noreferrer">{item.sourceName || 'Election source'}</a>}
      </div>)}
      {researchRelease?.releaseId && <p>Release {researchRelease.releaseId} · SHA-256 <code>{researchRelease.contentHash}</code></p>}
    </details>
  </section>;
}
