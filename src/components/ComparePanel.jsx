import React, { useEffect, useMemo, useState } from 'react';
import { num, pct, pp } from '../lib/analysis';
import { COMPARISON_SORTS, comparisonAreas, downloadComparisonCsv } from '../lib/comparison';
import { downloadComparisonPng } from '../lib/comparison-png';
import { addResearchPlace, downloadNewsroomPack, removeResearchPlace, selectResearchPairs, makeNewsroomPack } from '../lib/research-workspace';
import { RESEARCH_METHODS } from '../lib/research-methods.mjs';
import PrivateScenarioLibrary from './PrivateScenarioLibrary';

export default function ComparePanel({ election, seats, comparison, comparisonSeats, model, pairs,
  filters, onFilters, onSelectSeat, error, boundaries, comparisonBoundaries, boundarySets = [], sources = [],
  selectedPlaceIds = [], onSelectedPlaceIdsChange = () => {}, polls = [], pollingData = null, manifest = null, researchRelease = null,
  storyDraft = {}, onStoryDraftChange = () => {}, onOpenPrivateSave = () => {}, onMarkPrivate = () => {} }) {
  const [showAllParties, setShowAllParties] = useState(false);
  const [page, setPage] = useState(0);
  const [placeSearch, setPlaceSearch] = useState('');
  const [replayMessage, setReplayMessage] = useState('');
  const [exportingPng, setExportingPng] = useState(false);
  const [pngExportStatus, setPngExportStatus] = useState('');
  const selectedPairs = useMemo(() => selectResearchPairs(model?.pairs || [], selectedPlaceIds), [model?.pairs, selectedPlaceIds]);
  const storyHeadline = storyDraft.headline || '';
  const storyAngle = storyDraft.angle || '';
  const storyVerificationNotes = storyDraft.verificationNotes || '';
  const storyQuestion = storyDraft.question || '';
  const storyCaption = storyDraft.caption || '';
  const storyAltText = storyDraft.altText || '';
  const briefingPinReady = Boolean(researchRelease?.releaseId && /^[a-f0-9]{64}$/.test(researchRelease?.contentHash || ''));
  const updateStoryDraft = (key, value) => onStoryDraftChange({ ...storyDraft, [key]: value });
  const privateStudyState = {
    view: 'compare', election: election?.id, compare: comparison?.id,
    compareSeats: selectedPairs.map(({ current }) => current.id),
    dataRelease: researchRelease?.releaseId || null,
    dataHash: researchRelease?.contentHash || null,
    methodVersion: RESEARCH_METHODS.comparison,
    newsroomMethodVersion: RESEARCH_METHODS.newsroomPack,
    researchDraft: {
      headline: storyHeadline, angle: storyAngle, verificationNotes: storyVerificationNotes,
      question: storyQuestion, caption: storyCaption, altText: storyAltText,
    },
  };
  const placeMatches = useMemo(() => placeSearch.trim() ? (model?.pairs || []).filter((pair) => !selectedPlaceIds.includes(pair.current.id)
    && [pair.current.name, pair.current.gss, pair.current.areaCode, pair.current.id]
      .some((value) => String(value || '').toLowerCase().includes(placeSearch.trim().toLowerCase())))
    .slice(0, 8) : [], [model?.pairs, placeSearch, selectedPlaceIds]);
  useEffect(() => setPage(0), [filters, election?.id, comparison?.id]);
  if (!comparison) return <p className="hint">Choose a comparison election above.</p>;
  if (error) return <p role="alert" className="boundary-warning">Comparison data could not be loaded. Choose another election or reload to retry.</p>;
  if (!comparisonSeats) return <p className="hint" role="status">Loading comparison results…</p>;
  const pageCount = Math.max(1, Math.ceil(pairs.length / 25));
  const activePage = Math.min(page, pageCount - 1);
  const mainParties = model.parties.filter((row) => row.selected || row.previous || Math.max(row.selectedShare || 0, row.previousShare || 0) >= .002);
  const displayedParties = showAllParties ? model.parties : mainParties;
  const update = (patch) => onFilters({ ...filters, ...patch });
  const newsroomPack = () => makeNewsroomPack({
    headline: storyHeadline, angle: storyAngle, verificationNotes: storyVerificationNotes,
    question: storyQuestion, caption: storyCaption, altText: storyAltText, pairs: selectedPairs,
    election, comparison, polls, pollingProvider: pollingData?.provider, pollingUpdatedAt: pollingData?.updatedAt, sourceCatalog: sources, manifest, researchRelease,
    replayUrl: typeof window === 'undefined' ? '' : window.location.href,
  });
  const copyReplayLink = async () => {
    if (typeof window === 'undefined') return;
    try {
      await window.navigator.clipboard.writeText(window.location.href);
      setReplayMessage('Public replay link copied. It contains released result IDs and version pins, not private draft text.');
    } catch {
      setReplayMessage('Copy is unavailable here. Copy the address bar to share this public comparison. Private draft text is not in the link.');
    }
  };
  const exportPng = async () => {
    setExportingPng(true);
    setPngExportStatus('Preparing comparison PNG…');
    try {
      await downloadComparisonPng({ election, comparison, model, pairs, filters, boundaries,
        comparisonBoundaries, boundarySets, sources });
      setPngExportStatus('Comparison PNG downloaded.');
    } catch (exportError) {
      setPngExportStatus(`PNG export failed: ${exportError?.message || 'unknown error'}`);
    } finally {
      setExportingPng(false);
    }
  };
  return (
    <section className="compare-panel">
      <p className="comparison-eyebrow">Election comparison</p>
      <h2>{election.label} <span className="muted">versus</span> {comparison.label}</h2>
      <p className="note">All changes show {election.label} minus {comparison.label}. Select an area to update totals and both maps; open a seat name for its sourced, same-boundary 2019-notional to 2024 dossier.</p>
      <label className="comparison-control">Area
        <select aria-label="Area" value={filters.area} onChange={(event) => update({ area: event.target.value })}>
          <option value="">United Kingdom</option>
          {comparisonAreas(seats, comparisonSeats).map((area) => <option key={area}>{area}</option>)}
        </select>
      </label>
      {!model.sameBoundaries && <p className="boundary-warning">These elections use different constituency boundaries. Area totals can be compared, but no seat-by-seat changes are inferred.</p>}
      {model.sameBoundaries && <section className="research-story-builder" aria-labelledby="research-story-title">
        <p className="comparison-eyebrow">Newsroom Studio</p>
        <h3 id="research-story-title">Build a reusable, sourced brief</h3>
        <p className="note">Choose 2–5 matched constituencies across the available nations. Frame the reporting question, record the angle and checks, then export an editorial brief with the underlying comparison, source links, boundary notes and exact data pin. Save privately to reopen and revise. Public replay links carry the released selections and pins only, never draft text.</p>
        <label className="search research-place-search"><span>Find a constituency</span><input type="search" value={placeSearch} onChange={(event) => setPlaceSearch(event.target.value)} placeholder="Search name or area code" /></label>
        {placeMatches.length > 0 && <ul className="research-place-matches" aria-label="Matching constituencies to add">
          {placeMatches.map((pair) => <li key={pair.current.id}><button type="button" onClick={() => {
            onSelectedPlaceIdsChange(addResearchPlace(selectedPlaceIds, pair.current.id));
            setPlaceSearch('');
          }}><span>{pair.current.name}</span><small>{pair.current.region || pair.current.country || ''} · {pair.current.gss || pair.current.id}</small><strong>Add</strong></button></li>)}
        </ul>}
        {placeSearch.trim() && placeMatches.length === 0 && <p className="hint" role="status">No unselected matched constituencies found. These place-level comparisons require identical boundary sets.</p>}
        <p className="count" role="status">{selectedPairs.length} of 5 places selected{selectedPairs.length < 2 ? ' · choose at least 2 to export a comparison story' : ''}</p>
        {selectedPairs.length > 0 && <div className="compare-table-wrap research-selection-table-wrap">
          <table className="compare-table research-selection-table"><caption>Selected story places: winners, reported margins and turnout</caption>
            <thead><tr><th scope="col">Constituency</th><th scope="col">Baseline winner</th><th scope="col">Selected winner</th><th scope="col">Winner changed</th><th scope="col">Margins, baseline → selected</th><th scope="col">Action</th></tr></thead>
            <tbody>{selectedPairs.map(({ current, previous, changed }) => <tr key={current.id}>
              <th scope="row"><button type="button" className="link" onClick={() => onSelectSeat(current)}>{current.name}</button><small>{current.country || 'Nation not reported'} · {current.gss || current.areaCode || current.id}</small></th>
              <td>{previous.partyGroup || 'Not reported'}</td><td>{current.partyGroup || 'Not reported'}</td>
              <td>{changed ? 'Yes' : 'No'}</td><td>{Number.isFinite(previous.majority) ? num(previous.majority) : 'Not reported'} → {Number.isFinite(current.majority) ? num(current.majority) : 'Not reported'}</td>
              <td><button type="button" className="link" onClick={() => onSelectedPlaceIdsChange(removeResearchPlace(selectedPlaceIds, current.id))}>Remove {current.name}</button></td>
            </tr>)}</tbody>
          </table>
        </div>}
        <div className="research-story-fields">
          <label>Working headline<input maxLength={180} value={storyHeadline} onChange={(event) => updateStoryDraft('headline', event.target.value)} placeholder="A short headline to test against the data" /></label>
          <label>Reporting question<textarea rows="2" maxLength={1000} value={storyQuestion} onChange={(event) => updateStoryDraft('question', event.target.value)} placeholder="What changed between these results, and where?" /></label>
          <label>Story angle<textarea rows="2" maxLength={1000} value={storyAngle} onChange={(event) => updateStoryDraft('angle', event.target.value)} placeholder="What interpretation are you checking against the evidence?" /></label>
          <label>Figures and source checks<textarea rows="2" maxLength={1000} value={storyVerificationNotes} onChange={(event) => updateStoryDraft('verificationNotes', event.target.value)} placeholder="Record which source rows or totals need verification before publication." /></label>
          <label>Chart caption<textarea rows="2" maxLength={1000} value={storyCaption} onChange={(event) => updateStoryDraft('caption', event.target.value)} placeholder="Summarise what the comparison shows." /></label>
          <label>Chart alternative text<textarea rows="2" maxLength={1000} value={storyAltText} onChange={(event) => updateStoryDraft('altText', event.target.value)} placeholder="Describe the main pattern for someone who cannot see the chart." /></label>
        </div>
        <details className="briefing-preview">
          <summary>Preview briefing and release pin</summary>
          <h4>{storyHeadline || `${election.label} versus ${comparison.label}`}</h4>
          <p><strong>Question:</strong> {storyQuestion || 'Add a reporting question.'}</p>
          <p><strong>Angle to verify:</strong> {storyAngle || 'Add a proposed interpretation.'}</p>
          <p><strong>Verification checks:</strong> {storyVerificationNotes || 'Add figures and source rows to verify.'}</p>
          <p>Selected places: {selectedPairs.length ? selectedPairs.map(({ current }) => `${current.name} (${current.country || 'nation not reported'})`).join('; ') : 'none'}.</p>
          <p>{briefingPinReady ? `Pinned data release ${researchRelease.releaseId}; SHA-256 ${researchRelease.contentHash}; methods ${RESEARCH_METHODS.newsroomPack} and ${RESEARCH_METHODS.comparison}.` : 'Waiting for a verified data release hash. Sourced brief export and private saving are unavailable until the release pin is ready.'}</p>
        </details>
        <div className="research-story-actions">
          <button type="button" className="primary-action" disabled={selectedPairs.length < 2 || !briefingPinReady} onClick={() => downloadNewsroomPack(newsroomPack())}>Download sourced newsroom brief</button>
          <button type="button" className="secondary-action" disabled={selectedPairs.length < 2} onClick={() => downloadComparisonCsv(model, selectedPairs, election, comparison, { ...filters, changesOnly: false, query: 'selected story places' })}>Download selected places CSV</button>
          <button type="button" className="secondary-action" disabled={selectedPairs.length < 2} onClick={copyReplayLink}>Copy public replay link</button>
        </div>
        {replayMessage && <p className="note" role="status">{replayMessage}</p>}
        <p className="note">CSV and PNG comparison exports remain available below. The optional polling references are national voting-intention observations, not local estimates. Saving stores the selected data IDs and editorial draft privately under this signed-in account.</p>
        <PrivateScenarioLibrary currentState={privateStudyState} onOpen={onOpenPrivateSave} onMarkPrivate={onMarkPrivate} />
        {pollingData?.provider && <details className="comparison-sources research-polling-method">
          <summary>Polling archive source, freshness and method</summary>
          <p><strong>{pollingData.provider.name}</strong>; archive updated {pollingData.updatedAt || 'date not reported'}. {pollingData.provider.coverage}</p>
          <p>{pollingData.provider.averagePolicy}</p>
          <p>{pollingData.provider.license ? `Licence: ${pollingData.provider.license}. ` : ''}{pollingData.provider.attribution || ''}</p>
          <p>{pollingData.provider.sourceUrl && <a href={pollingData.provider.sourceUrl} target="_blank" rel="noreferrer">Provider and source notes</a>}{pollingData.provider.datasetUrl && <> · <a href={pollingData.provider.datasetUrl} target="_blank" rel="noreferrer">Dataset</a></>}</p>
          <p>National poll results are context only. Great Britain and UK coverage are kept distinct, and fieldwork dates do not replace first-publication dates.</p>
        </details>}
      </section>}
      {[election, comparison].filter((item) => item.caveat).map((item) => <p className="note" key={item.id}><strong>{item.label}:</strong> {item.caveat}</p>)}
      <div className="compare-metrics">
        <div><strong>{num(model.current.length)}</strong><span>selected seats · {filters.area || 'UK'}</span></div>
        <div><strong>{num(model.previous.length)}</strong><span>baseline seats · {filters.area || 'UK'}</span></div>
        {model.sameBoundaries && <>
          <div><strong>{num(model.changed)}</strong><span>winner changes / {num(model.pairs.length)} matched seats</span></div>
          <div><strong>{model.turnout.value === null ? '—' : `${pp(model.turnout.value)} pp`}</strong><span>mean turnout movement · {model.turnout.count} seats with data</span></div>
        </>}
      </div>
      {model.sameBoundaries && <p className="note">Mean majority movement: {model.majority.value === null ? '—' : `${model.majority.value > 0 ? '+' : ''}${num(Math.round(model.majority.value))} votes`} · {model.majority.count} seats with data.</p>}
      <h3 className="sub">Party balance · {filters.area || 'UK'}</h3>
      <div className="compare-table-wrap">
        <table className="compare-table">
          <caption className="sr-only">Seats and vote-share movement, selected election minus baseline</caption>
          <thead><tr><th scope="col">Party</th><th scope="col" title={election.label}>Selected</th><th scope="col" title={comparison.label}>Baseline</th><th scope="col">Seats ±</th><th scope="col">Vote pp ±</th></tr></thead>
          <tbody>{displayedParties.map((row) => <tr key={row.party}>
            <th scope="row"><span className="dot" style={{ background: row.colour }} aria-hidden="true" />{row.party}</th>
            <td className="num">{num(row.selected)}</td><td className="num">{num(row.previous)}</td>
            <td className="num">{row.selected - row.previous > 0 ? '+' : ''}{num(row.selected - row.previous)}</td>
            <td className="num" title={`${pct(row.previousShare)} → ${pct(row.selectedShare)}`}>{pp(row.shareDelta)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {model.parties.length > mainParties.length && <button type="button" className="link" onClick={() => setShowAllParties(!showAllParties)}>{showAllParties ? 'Show major parties' : `Show all ${model.parties.length} parties`}</button>}
      <p className="note">Vote shares use total party votes divided by valid votes in the selected area. Grouped source categories remain grouped.</p>
      {model.sameBoundaries && <>
        <h3 className="sub">Explore matched seats</h3>
        <div className="comparison-filters">
          <label className="comparison-check"><input type="checkbox" checked={filters.changesOnly} onChange={(event) => update({ changesOnly: event.target.checked })} />Winner changes only</label>
          <label className="search"><span className="sr-only">Search comparison seats or parties</span><input type="search" placeholder="Search seat or either party…" value={filters.query} onChange={(event) => update({ query: event.target.value })} /></label>
          <label className="comparison-control">Order
            <select aria-label="Order" value={filters.sort} onChange={(event) => update({ sort: event.target.value })}>{Object.entries(COMPARISON_SORTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          </label>
        </div>
        <p className="count" role="status">{pairs.length} of {model.pairs.length} matched seats · both maps highlight this selection</p>
        <ul className="comparison-seat-results">{pairs.slice(activePage * 25, (activePage + 1) * 25).map((pair) => <li key={pair.current.id}>
          <button type="button" onClick={() => onSelectSeat(pair.current)}>
            <strong>{pair.current.name}</strong>
            <span>{pair.previous.partyGroup} → {pair.current.partyGroup}</span>
            <small>Selected margin {num(pair.current.majority)} · turnout {pp(pair.turnoutDelta)} pp</small>
          </button>
        </li>)}</ul>
        {!pairs.length && <p className="hint">No seats match these filters. Try another area or include unchanged winners.</p>}
        {pageCount > 1 && <nav className="comparison-pagination" aria-label="Comparison seat pages">
          <button type="button" disabled={!activePage} onClick={() => setPage(activePage - 1)}>Previous</button>
          <span>{activePage + 1} / {pageCount}</span>
          <button type="button" disabled={activePage + 1 >= pageCount} onClick={() => setPage(activePage + 1)}>Next</button>
        </nav>}
      </>}
      <button type="button" className="primary-action comparison-export" onClick={() => downloadComparisonCsv(model, pairs, election, comparison, filters)}>
        Export {model.sameBoundaries ? `${pairs.length} matched seats` : 'area party totals'}
      </button>
      <button type="button" className="secondary-action comparison-export-png" disabled={exportingPng} onClick={exportPng}>
        {exportingPng ? 'Preparing PNG…' : 'Export comparison PNG'}
      </button>
      {pngExportStatus && <p className="note" role="status">{pngExportStatus}</p>}
      <p className="note">Includes election types, boundaries, area and source links{model.sameBoundaries ? ', plus the active seat filters' : ''}.</p>
      <details className="comparison-sources"><summary>Sources and boundary sets</summary>{[election, comparison].map((item) => <p key={item.id}><strong>{item.label}</strong><br />{item.boundaryLabel || item.boundarySetId}<br />{item.sourceUrl ? <a href={item.sourceUrl} target="_blank" rel="noreferrer">{item.sourceName || 'Election source'}</a> : 'Source link unavailable'}</p>)}</details>
    </section>
  );
}
