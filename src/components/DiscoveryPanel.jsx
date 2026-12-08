import React, { useEffect, useMemo, useRef, useState } from 'react';
import { downloadCsvRows } from '../lib/share';
import {
  makeDiscoveryChallenge, makeHullTrailEvidence, makeRegionalTrailOptions,
  readDiscoveryHistory, readDiscoveryTrailProgress, saveDiscoveryAttempt, saveDiscoveryTrailProgress,
} from '../lib/discovery';
import TeachingStudio from './TeachingStudio';

const number = (value) => Number.isFinite(value) ? new Intl.NumberFormat('en-GB').format(value) : 'Not reported';
const percentage = (value) => Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : 'Not reported';

function localToday() {
  return new Date().toISOString().slice(0, 10);
}

export default function DiscoveryPanel({ seats = [], currentResults = null, notionalResults = null,
  releaseId, releaseHash = '', date = localToday(), source = null, onDateChange = () => {},
  onOpenSeat = () => {}, onCompare = () => {}, onOpenLab = () => {} }) {
  const generatedRound = useMemo(() => {
    try { return makeDiscoveryChallenge(seats, date, releaseId); } catch { return null; }
  }, [seats, date, releaseId]);
  const hullEvidence = useMemo(() => makeHullTrailEvidence(currentResults, notionalResults), [currentResults, notionalResults]);
  const regionalOptions = useMemo(() => makeRegionalTrailOptions(seats, date, releaseId), [seats, date, releaseId]);
  const [history, setHistory] = useState(() => readDiscoveryHistory());
  const [roundOverride, setRoundOverride] = useState(null);
  const [challengeChoice, setChallengeChoice] = useState('');
  const [challengeRevealed, setChallengeRevealed] = useState(false);
  const trailKey = `${releaseId || ''}:${date || ''}`;
  const initialTrail = readDiscoveryTrailProgress()[trailKey] || {};
  const [hullGuess, setHullGuess] = useState(initialTrail.hullGuess || '');
  const [hullRevealed, setHullRevealed] = useState(Boolean(initialTrail.hullRevealed));
  const [regionalGuess, setRegionalGuess] = useState(initialTrail.regionalGuess || '');
  const [regionalRevealed, setRegionalRevealed] = useState(Boolean(initialTrail.regionalRevealed));
  const [message, setMessage] = useState('');
  const loadedTrailKey = useRef(trailKey);
  const round = roundOverride || generatedRound;
  const changedHull = hullEvidence.filter((row) => row.changed);
  const changedHullSeat = changedHull[0] || null;
  const regionalAnswer = regionalOptions.length >= 2
    ? regionalOptions.slice().sort((a, b) => a.majority - b.majority)[0] : null;
  const regionalTie = regionalAnswer && regionalOptions.filter((row) => row.majority === regionalAnswer.majority).length > 1;

  useEffect(() => {
    if (roundOverride) return;
    setRoundOverride(null);
    setChallengeChoice('');
    setChallengeRevealed(false);
  }, [generatedRound?.id, roundOverride]);

  useEffect(() => {
    if (loadedTrailKey.current === trailKey) return;
    loadedTrailKey.current = trailKey;
    const saved = readDiscoveryTrailProgress()[trailKey] || {};
    setHullGuess(saved.hullGuess || '');
    setHullRevealed(Boolean(saved.hullRevealed));
    setRegionalGuess(saved.regionalGuess || '');
    setRegionalRevealed(Boolean(saved.regionalRevealed));
  }, [trailKey]);

  const persistTrailProgress = (patch = {}) => {
    saveDiscoveryTrailProgress(releaseId, date, {
      hullGuess, hullRevealed, regionalGuess, regionalRevealed, ...patch,
    });
  };

  const revealChallenge = () => {
    if (!round || !challengeChoice) return;
    setChallengeRevealed(true);
    try { setHistory(saveDiscoveryAttempt(round, challengeChoice)); } catch { setHistory(readDiscoveryHistory()); }
  };

  const replayRound = (saved) => {
    setRoundOverride(saved);
    setChallengeChoice(saved.selectedId || '');
    setChallengeRevealed(true);
    if (saved.releaseId === releaseId) onDateChange(saved.date, releaseId);
    setMessage(`Replaying the saved round from ${saved.date}. Your progress stays on this device.`);
  };

  const exportTrail = () => {
    const hullRows = hullEvidence.map((row) => ({
      stage: 'Hull and East Yorkshire: 2019 notional to 2024',
      constituency: row.name,
      code: row.id,
      baseline_result_type: row.baselineType,
      selected_result_type: row.selectedType,
      baseline_winner: row.baselineWinner,
      selected_winner: row.selectedWinner,
      winner_changed: row.changed,
      baseline_majority_votes: row.baselineMajority,
      selected_majority_votes: row.selectedMajority,
      baseline_turnout: row.baselineTurnout,
      selected_turnout: row.selectedTurnout,
      boundary_set: row.boundarySetId,
    }));
    const regionalRows = regionalOptions.map((row) => ({
      stage: 'Beyond Hull: 2024 declared majority comparison',
      constituency: row.name,
      code: row.id,
      geography_group: row.group,
      result_type: 'declared result',
      winner: row.party,
      majority_votes: row.majority,
      turnout: row.turnout,
      electorate_denominator: row.electorate,
      valid_votes: row.validVotes,
      boundary_set: '2024',
    }));
    downloadCsvRows('genny-tracks-discovery-findings.csv', [
      'stage', 'constituency', 'code', 'geography_group', 'baseline_result_type', 'selected_result_type',
      'baseline_winner', 'selected_winner', 'winner', 'winner_changed', 'baseline_majority_votes',
      'selected_majority_votes', 'majority_votes', 'baseline_turnout', 'selected_turnout', 'turnout',
      'electorate_denominator', 'valid_votes', 'boundary_set', 'data_release_id', 'method_version',
      'source', 'source_url', 'licence',
    ], [...hullRows, ...regionalRows].map((row) => [
      row.stage, row.constituency, row.code, row.geography_group || '', row.baseline_result_type || '',
      row.selected_result_type || '', row.baseline_winner || '', row.selected_winner || '', row.winner || '',
      row.winner_changed ?? '', row.baseline_majority_votes ?? '', row.selected_majority_votes ?? '',
      row.majority_votes ?? '', row.baseline_turnout ?? '', row.selected_turnout ?? '', row.turnout ?? '',
      row.electorate_denominator ?? '', row.valid_votes ?? '', row.boundary_set || '', releaseId,
      'release-seeded-national-discovery-v2; same-boundary-2019-notional-2024-v1',
      source?.name || 'House of Commons Library, CBP-10009',
      source?.url || 'https://commonslibrary.parliament.uk/research-briefings/cbp-10009/',
      source?.license || 'Open Parliament Licence v3.0',
    ]));
    setMessage('Sourced findings CSV downloaded with source, licence, method and data release.');
  };

  const compareTrailPlaces = () => {
    const ids = [changedHullSeat?.id, regionalGuess].filter(Boolean);
    if (ids.length >= 2) onCompare(ids);
  };

  const challengeSource = round?.source || source || {
    label: 'House of Commons Library, CBP-10009',
    url: 'https://commonslibrary.parliament.uk/research-briefings/cbp-10009/',
    licence: 'Open Parliament Licence v3.0',
  };

  return (
    <section className="discovery-panel" aria-labelledby="discovery-heading">
      <header className="discovery-heading">
        <p className="eyebrow">Public data discovery</p>
        <h2 id="discovery-heading">Explore election evidence</h2>
        <p>Make a small prediction, reveal the published result, then open the same seats in the map, Compare and Election Lab. Seat pages include a sourced 2019-notional to 2024 dossier where the 2024 boundaries match. These are historical facts and methods exercises, not forecasts.</p>
      </header>

      <section className="discovery-card discovery-challenge" aria-labelledby="daily-challenge-heading">
        <div className="discovery-card-heading">
          <div><p className="eyebrow">National challenge</p><h3 id="daily-challenge-heading">A real 2024 result</h3></div>
          <label className="discovery-date">Round date
            <input type="date" value={date} onChange={(event) => { setRoundOverride(null); onDateChange(event.target.value, releaseId); }} />
          </label>
        </div>
        {!round ? <p className="hint" role="status">This release does not have three UK nations with distinct reported values for this question. Missing values are skipped; no round is invented.</p> : <>
          <p className="discovery-question">{round.prompt}</p>
          <fieldset className="discovery-options" disabled={challengeRevealed}>
            <legend className="sr-only">Choose one constituency</legend>
            {round.options.map((option) => (
              <label className="discovery-option" key={option.id}>
                <input type="radio" name="discovery-challenge" value={option.id} checked={challengeChoice === option.id} onChange={() => setChallengeChoice(option.id)} />
                <span><strong>{option.name}</strong><small>{[option.region, option.country].filter(Boolean).join(' · ')} · {option.id}</small></span>
              </label>
            ))}
          </fieldset>
          {!challengeRevealed
            ? <button type="button" className="primary-action" disabled={!challengeChoice} onClick={revealChallenge}>Reveal the source result</button>
            : <div className="discovery-reveal" role="status">
              <p className={challengeChoice === round.answerId ? 'discovery-outcome correct' : 'discovery-outcome'}>{challengeChoice === round.answerId ? 'Your answer is right.' : 'Here is the published answer.'}</p>
              <p><strong>{round.options.find((option) => option.id === round.answerId)?.name}</strong> — {round.options.find((option) => option.id === round.answerId)?.valueLabel}.</p>
              <p>{round.explanation}</p>
              <div className="compare-table-wrap discovery-table-wrap"><table className="discovery-table">
                <caption>Published 2024 values for all {round.options.length} choices</caption>
                <thead><tr><th scope="col">Constituency</th><th scope="col">Question value</th><th scope="col">Majority</th><th scope="col">Turnout</th><th scope="col">Electorate</th><th scope="col">Valid votes</th></tr></thead>
                <tbody>{round.options.map((option) => <tr key={option.id}><th scope="row">{option.name}</th><td>{option.valueLabel}</td><td>{number(option.majority)} votes</td><td>{percentage(option.turnout)}</td><td>{number(option.electorate)}</td><td>{number(option.validVotes)}</td></tr>)}</tbody>
              </table></div>
              <p className="note">{round.missingPolicy} Source values refer to the declared 2024 result on 2024 constituency boundaries. Nations represented: {round.coverage.countries.join(', ')}.{round.coverage.excludedCountries.length ? ` Missing eligible data for: ${round.coverage.excludedCountries.join(', ')}.` : ' England, Scotland, Wales and Northern Ireland are all represented.'} This uses UK results, not a GB-only poll.</p>
              <div className="discovery-actions">
                {round.options.map((option) => <button key={option.id} type="button" className="secondary-action" onClick={() => onOpenSeat(option.id)}>Open {option.name}</button>)}
                <button type="button" className="primary-action" onClick={() => onCompare(round.options.map((option) => option.id))}>Compare these {round.options.length} seats</button>
              </div>
              <p className="discovery-source">Source: <a href={challengeSource.url} target="_blank" rel="noreferrer">{challengeSource.label}</a>; {challengeSource.licence || 'licence not reported'}. Data release {round.releaseId}; method {round.methodVersion}.</p>
            </div>}
        </>}
        <p className="discovery-local-note">Progress history is saved in this browser only. There is no account wall, leaderboard or tracking.</p>
        {history.length > 0 && <details className="discovery-history">
          <summary>Replay a past round on this device ({history.length})</summary>
          <ol>{history.map((saved) => <li key={saved.id}><button type="button" onClick={() => replayRound(saved)}>{saved.date} · {saved.correct ? 'correct' : 'reveal viewed'} · {saved.prompt}</button><small>Data release {saved.releaseId}</small></li>)}</ol>
        </details>}
      </section>

      <TeachingStudio
        seats={seats}
        date={date}
        releaseId={releaseId}
        releaseHash={releaseHash}
        source={source}
        onOpenSeat={onOpenSeat}
        onCompare={onCompare}
      />

      <section className="discovery-card discovery-trail" aria-labelledby="hull-trail-heading">
        <div><p className="eyebrow">Guided trail · Hull and East Yorkshire</p><h3 id="hull-trail-heading">Trace one result across a boundary-matched comparison</h3></div>
        <p className="note">Start with these six named constituencies: Kingston upon Hull East; Kingston upon Hull North and Cottingham; Kingston upon Hull West and Haltemprice; Beverley and Holderness; Bridlington and The Wolds; and Goole and Pocklington. The 2019 figures are published notional party estimates on 2024 boundaries, not declared candidate results.</p>
        {hullEvidence.length !== 6 ? <p className="hint" role="status">This trail is unavailable because the released 2019 notional and 2024 files do not both contain all six named constituencies on the same 2024 boundary set.</p> : <>
          <fieldset className="discovery-options">
            <legend><strong>Step 1 · Predict</strong> Which of the six had a different winning party in 2024 than the 2019 notional estimate?</legend>
            {hullEvidence.map((row) => <label className="discovery-option" key={row.id}>
              <input type="radio" name="hull-trail" value={row.id} checked={hullGuess === row.id} onChange={() => { setHullGuess(row.id); persistTrailProgress({ hullGuess: row.id }); }} />
              <span><strong>{row.name}</strong><small>{row.id}</small></span>
            </label>)}
          </fieldset>
          <button type="button" className="secondary-action" disabled={!hullGuess} onClick={() => { setHullRevealed(true); persistTrailProgress({ hullRevealed: true }); }}>Check the 2019-to-2024 evidence</button>
          {hullRevealed && <div className="discovery-evidence" role="status">
            <p className="discovery-outcome">{changedHull.length === 1
              ? `${changedHull[0].name} changed winner party: ${changedHull[0].baselineWinner} in the published notional estimate to ${changedHull[0].selectedWinner} in the declared result.`
              : `${changedHull.length} of these six constituencies changed winner party.`}</p>
            <div className="compare-table-wrap"><table className="discovery-table">
              <caption>2019 published notional party winner and 2024 declared winner, same 2024 boundaries</caption>
              <thead><tr><th scope="col">Constituency</th><th scope="col">2019 notional winner</th><th scope="col">2024 declared winner</th><th scope="col">Changed</th><th scope="col">Majority, notional → declared</th></tr></thead>
              <tbody>{hullEvidence.map((row) => <tr key={row.id}><th scope="row"><button type="button" className="link" onClick={() => onOpenSeat(row.id)}>{row.name}</button></th><td>{row.baselineWinner}</td><td>{row.selectedWinner}</td><td>{row.changed ? 'Yes' : 'No'}</td><td>{number(row.baselineMajority)} → {number(row.selectedMajority)} votes</td></tr>)}</tbody>
            </table></div>
            <p className="note">Winner party means reported party totals for the notional file and declared candidate totals for 2024. A difference is an observed comparison between these two releases; it does not establish why votes changed.</p>
          </div>}

          {regionalOptions.length >= 2 && <div className="discovery-trail-step">
            <fieldset className="discovery-options">
              <legend><strong>Step 2 · Look beyond East Yorkshire</strong> Which of these seats in other UK areas had the smallest reported 2024 majority?</legend>
              {regionalOptions.map((row) => <label className="discovery-option" key={row.id}>
                <input type="radio" name="regional-trail" value={row.id} checked={regionalGuess === row.id} onChange={() => { setRegionalGuess(row.id); persistTrailProgress({ regionalGuess: row.id }); }} />
                <span><strong>{row.name}</strong><small>{row.group} · {row.id}</small></span>
              </label>)}
            </fieldset>
            <button type="button" className="secondary-action" disabled={!regionalGuess || regionalTie} onClick={() => { setRegionalRevealed(true); persistTrailProgress({ regionalRevealed: true }); }}>Reveal the published margins</button>
            {regionalTie && <p className="hint" role="status">This set includes tied reported majorities, so it has no unique smallest seat. The comparison is withheld.</p>}
            {regionalRevealed && regionalAnswer && <div className="discovery-evidence" role="status">
              <p className="discovery-outcome">{regionalOptions.find((row) => row.id === regionalAnswer.id)?.name} had the smallest reported majority of {number(regionalAnswer.majority)} votes among these options.</p>
              <div className="compare-table-wrap"><table className="discovery-table">
                <caption>Real 2024 declared margins with area and denominator context</caption>
                <thead><tr><th scope="col">Constituency</th><th scope="col">Area</th><th scope="col">Majority</th><th scope="col">Turnout</th><th scope="col">Electorate</th><th scope="col">Action</th></tr></thead>
                <tbody>{regionalOptions.map((row) => <tr key={row.id}><th scope="row">{row.name}</th><td>{row.group}</td><td>{number(row.majority)} votes</td><td>{percentage(row.turnout)}</td><td>{number(row.electorate)}</td><td><button type="button" className="link" onClick={() => onOpenSeat(row.id)}>Open seat</button></td></tr>)}</tbody>
              </table></div>
              <p className="note">The smallest margin is an observed 2024 result. Turnout uses the source-reported percentage of each constituency's electorate; the electorate count is shown as its denominator context.</p>
            </div>}
          </div>}

          <div className="discovery-finish">
            <h4>Step 3 · Continue the research</h4>
            <p className="discovery-local-note" role="status">On this device: step 1 {hullRevealed ? 'complete' : 'in progress'}; step 2 {regionalRevealed ? 'complete' : 'in progress'}.</p>
            <div className="discovery-actions">
              <button type="button" className="primary-action" disabled={!hullRevealed || !regionalRevealed || !changedHullSeat || !regionalGuess} onClick={compareTrailPlaces}>Compare the Hull change with your other area</button>
              <button type="button" className="secondary-action" disabled={!hullRevealed || !regionalRevealed} onClick={exportTrail}>Export sourced trail findings CSV</button>
              <button type="button" className="secondary-action" onClick={onOpenLab}>Open the hypothetical Election Lab scenario</button>
            </div>
            <p className="note">The Election Lab path is a fixed-vote counterfactual. It is hypothetical, not an observed result or a forecast. Private workspace saving is not enabled in this public discovery view; export keeps a local copy of the released evidence.</p>
          </div>
        </>}
        <details className="discovery-method">
          <summary>Sources, boundaries and method</summary>
          <p>2024 declared constituency candidate results: <a href={source?.url || 'https://commonslibrary.parliament.uk/research-briefings/cbp-10009/'} target="_blank" rel="noreferrer">{source?.name || 'House of Commons Library, CBP-10009'}</a>, {source?.license || 'Open Parliament Licence v3.0'}; 2024 boundaries.</p>
          <p>2019 comparison: <a href="https://electionresults.parliament.uk/" target="_blank" rel="noreferrer">UK Parliament Election Results</a>, published notional party totals on 2024 boundaries. This is modelled, not declared, and it does not identify individual candidates.</p>
          <p>Challenge method: {round?.methodVersion || 'release-seeded-national-discovery-v2'}; round seed uses UTC date plus immutable data release ID. Seats with missing values or ambiguous ties are skipped. Discovery history is stored only in this browser's local storage.</p>
        </details>
      </section>
      {message && <p className="share-status" role="status">{message}</p>}
    </section>
  );
}
