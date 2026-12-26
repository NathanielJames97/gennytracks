import React, { useState } from 'react';
import { ArrowLeft, ArrowLeftRight, BookOpen, ChevronRight, Download, ExternalLink, GraduationCap, Map as MapIcon } from 'lucide-react';
import { CopyCitation } from './CopyCitation';
import CensusPanel from './CensusPanel';
import ConstituencyDossier from './ConstituencyDossier';
import { num, pct, pp, pctAdaptive } from '../lib/analysis';
import { matchesWords, partyInk } from '../lib/explorer';
import { canonicalPartyName } from '../lib/parties.mjs';
import { downloadBallot } from '../lib/share';
import { PartyDot } from './ExplorerFilters';

function ScenarioResult({ scenario, seat }) {
  const projected = [...(scenario.simulatedCandidates || [])].sort((a, b) => b.share - a.share);
  return <section className="scenario-result">
    <h2 className="compact-heading">Applied 2024 scenario</h2>
    <p>Projected winner <strong>{scenario.projectedParty || scenario.partyGroup}</strong>
      {projected[0]?.name && ' · ' + projected[0].name}</p>
    <p>{scenario.scenarioHeldAtBaseline || !projected.length
      ? 'This seat stays at its declared result.' : 'Projected margin ' + pctAdaptive(projected[0].share - (projected[1]?.share || 0)) + '.'}
      {' '}Compare shares below. Choose Vote share to see the declared vote counts.</p>
  </section>;
}

export function ballotRows(seat) {
  const candidates = seat.candidates || [];
  const named = !seat.isNotional && candidates.some((row) => row.name);
  const rows = named || !seat.partyTotals?.length ? candidates : seat.partyTotals;
  // The grouped 2001 workbook is in source column order. Named candidates must
  // retain their source indices for matching to simulated candidates.
  return { named, rows: named ? rows : [...rows].sort((a, b) => b.votes - a.votes) };
}

function Ballot({ seat, election, query, releaseId, releaseHash, scenarioSeat }) {
  const { named, rows } = ballotRows(seat);
  const [mode, setMode] = useState(scenarioSeat ? 'projected' : 'share');
  const hasChange = named && rows.some((row) => Number.isFinite(row.change));
  const projected = scenarioSeat?.simulatedCandidates?.length > 0;
  const showProjection = mode === 'projected' && projected;
  const showChange = mode === 'change' && hasChange;
  const visible = named ? rows : rows.filter((row) => row.votes !== 0);
  if (!visible.length) return <p className="note">The source has no detailed ballot for this seat.</p>;
  return <section className="ballot">
    {(hasChange || projected) && <div className="between">
      <h2 className="compact-heading">{named ? 'Candidates' : 'Party totals'}</h2>
      <select aria-label="Ballot measure" value={mode} onChange={(e) => setMode(e.target.value)}>
        <option value="share">Vote share</option>
        {projected && <option value="projected">Scenario share</option>}
        {hasChange && <option value="change">Share change</option>}
      </select>
    </div>}
    <table className="ballot-table">
      <caption className="sr-only">{seat.name} · {election?.label} {named ? 'candidates' : 'party totals'}</caption>
      <thead><tr>
        <th scope="col">{named ? 'Candidate and party' : 'Party group'}</th>
        <th scope="col" className="num">{showProjection ? 'Declared' : 'Votes'}</th>
        <th scope="col" className="num">{showProjection ? 'Scenario' : showChange ? 'Change' : 'Share'}</th>
      </tr></thead>
      <tbody>{visible.map((row, index) => {
        const party = canonicalPartyName(row.partyGroup || row.party);
        const share = Number.isFinite(row.share) ? row.share : seat.validVotes > 0 ? row.votes / seat.validVotes : null;
        const shown = showProjection ? scenarioSeat.simulatedCandidates.find((r) => r.sourceIndex === index)?.share : share;
        const colour = partyInk(party, row.colour);
        return <tr key={index} className={query?.trim() && row.name && matchesWords(row.name, query) ? 'match' : ''}>
          <th scope="row">
            <div><PartyDot party={party} colour={colour} />
              <span>{named ? row.name || 'Name unavailable' : row.party}
                {named && <small>{row.party}{row.sittingMp ? ' · Sitting MP' : ''}</small>}</span>
            </div>
          </th>
          <td className="num">{showProjection ? pctAdaptive(share) : num(row.votes)}</td>
          <td className="num">
            {showChange ? pp(row.change) : pctAdaptive(shown)}
            {!showChange && Number.isFinite(shown) && <span className="share-track" aria-hidden="true">
              <i style={{ width: Math.min(shown * 100, 100) + '%', background: colour }} /></span>}
          </td>
        </tr>;
      })}</tbody>
    </table>
    {showChange && <p className="hint">Change in percentage points as reported by the source. A dash means no change figure was supplied.</p>}
    {!named && rows.length !== visible.length && <p className="hint">Groups with zero reported votes are included in the download.</p>}
    <button className="link" onClick={() => downloadBallot(seat, rows, election, releaseId, releaseHash, scenarioSeat)}>
      <Download />Download {named ? 'candidates' : 'party totals'} CSV</button>
  </section>;
}

function Facts({ seat, election, scenarioSeat }) {
  const outcome = seat.isNotional ? 'Notional estimate' : seat.resultType === 'hold' ? 'Hold'
    : seat.resultType === 'gain' ? 'Gain' + (seat.gainedFrom ? ' from ' + seat.gainedFrom : '') : '';
  return <>
    {scenarioSeat && <ScenarioResult seat={seat} scenario={scenarioSeat} />}
    <div className="winner">
      {seat.photo && <img src={import.meta.env.BASE_URL + seat.photo} alt="" loading="lazy" />}
      <div>
        {scenarioSeat && <p className="hint">Declared winner</p>}
        <strong>{seat.member || (seat.isNotional ? 'Leading party' : 'Winning party')}</strong>
        <span className="tag"><PartyDot party={seat.partyGroup} colour={seat.colour} />{seat.party || seat.partyGroup}
          {outcome && <span>{outcome}</span>}</span>
      </div>
    </div>
    <dl className="seat-figures">
      {[
        ['Majority', num(seat.majority)], ['Margin', pctAdaptive(seat.majorityShare)], ['Winning share', pctAdaptive(seat.winnerShare)],
        ['Turnout', pct(seat.turnout)], ['Valid votes', num(seat.validVotes)], ['Electorate', num(seat.electorate)],
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
    {seat.isNotional && <p className="note">Estimated party totals for 2019 on 2024 boundaries. The model has no individual candidate results.</p>}
    {election?.marginDataAvailable === false && <p className="note">The 2001 source groups parties together. It omits candidate names and the winning margin.</p>}
  </>;
}

export default function SeatPanel({ seat, election, onClose, backLabel = 'Explore', onOpenDiscovery, scenarioSeat,
  dossierReplay, onOpenCurrentSeat, onOpenCompareDossier, onCompare, onSources, query, historyPanel, onView,
  view = 'seat', releaseId, releaseHash }) {
  const [section, setSection] = useState('Results');
  const active = view === 'history' ? 'History' : section;
  const evidence = seat?.boundarySetId === '2024';
  if (!seat) return <p className="hint">Select a constituency on the map or in the table.</p>;
  const sections = ['Results', ...(historyPanel ? ['History'] : []), ...(seat.census ? ['Census'] : []), 'Sources'];
  const choose = (name) => {
    if (name === 'History') onView('history');
    else {
      if (view === 'history') onView('seat');
      setSection(name);
    }
  };
  return <section className="seat-profile">
    <div className="between seat-controls">
      <button className="link" type="button" onClick={onClose} aria-label={'Back to ' + backLabel}><ArrowLeft />{backLabel}</button>
      <button type="button" className="link show-map" onClick={() => {
        const target = document.getElementById('seat-map');
        target?.focus();
        target?.scrollIntoView({ block: 'center' });
      }}><MapIcon />Map</button>
      {onCompare && <button type="button" className="btn" onClick={onCompare}><ArrowLeftRight />Compare</button>}
    </div>
    <h1>{seat.name}</h1>
    <p className="profile-meta">{[election?.label, seat.region || seat.country, seat.gss || seat.id].filter(Boolean).join(' · ')}</p>
    <div className="summary-switch" role="group" aria-label="Constituency details">
      {sections.map((name) => <button key={name} aria-pressed={active === name} onClick={() => choose(name)}>{name}</button>)}
    </div>
    {active === 'Results' && <>
      <Facts {...{ seat, election, scenarioSeat }} />
      <Ballot {...{ seat, election, query, releaseId, releaseHash, scenarioSeat }} />
      {seat.notes && <p className="note">{seat.notes}</p>}
      {seat.declarationTime && <p className="hint">Declared {seat.declarationTime.replace('T', ' ')}</p>}
      {evidence && <button className="evidence-link" onClick={() => choose('Sources')}>
        <BookOpen /><span>2019–2024 evidence<small>Party totals on the same boundaries</small></span><ChevronRight /></button>}
    </>}
    {active === 'History' && historyPanel}
    {active === 'Census' && <CensusPanel seat={seat} />}
    {active === 'Sources' && <div className="seat-sources">
      <h2 className="compact-heading">Result source</h2>
      {election?.sourceUrl && <a href={election.sourceUrl} target="_blank" rel="noreferrer">{election.sourceName} <ExternalLink size={15} /></a>}
      <p>{[election?.sourceLicense, election?.boundaryLabel].filter(Boolean).join(' · ')}</p>
      {election?.caveat && <p>{election.caveat}</p>}
      {election?.boundaryCaveat && <p>{election.boundaryCaveat}</p>}
      {seat.memberWiki && <a href={seat.memberWiki} target="_blank" rel="noreferrer">{seat.member} on Wikipedia <ExternalLink size={15} /></a>}
      {election && <CopyCitation election={election} seat={seat} releaseId={releaseId} />}
      {onSources && <button className="link" onClick={onSources}>All sources and coverage <ChevronRight /></button>}
      {evidence && <ConstituencyDossier seat={seat} replay={dossierReplay} onOpenCurrentSeat={onOpenCurrentSeat} onOpenCompare={onOpenCompareDossier} />}
    </div>}
    {onOpenDiscovery && evidence && <button type="button" className="link profile-teach" onClick={onOpenDiscovery}>
      <GraduationCap />Explore this seat in Teaching</button>}
  </section>;
}
