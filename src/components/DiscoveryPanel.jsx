import React, { useEffect, useMemo, useRef, useState } from 'react';
import { downloadCsvRows } from '../lib/share';
import {
  makeDiscoveryChallenge, makeHullTrailEvidence, makeRegionalTrailOptions,
  readDiscoveryHistory, readDiscoveryTrailProgress, saveDiscoveryAttempt, saveDiscoveryTrailProgress,
} from '../lib/discovery';
import { ArrowLeftRight, BookOpen, Compass, Download, Eye, RotateCcw, Route } from 'lucide-react';
import Exercise, { AnswerOptions } from './Exercise';
import TeachingMap from './TeachingMap';
import TeachingStudio from './TeachingStudio';

const number = (value) => Number.isFinite(value) ? new Intl.NumberFormat('en-GB').format(value) : 'Not reported';
const percentage = (value) => Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : 'Not reported';

function localToday() {
  return new Date().toISOString().slice(0, 10);
}

export default function DiscoveryPanel({ lesson = 'round', changeLesson, assignment, privateMode, boundaries, seats = [], currentResults = null, notionalResults = null,
  releaseId, releaseHash = '', date = localToday(), source = null, onDateChange = () => {},
  onOpenSeat = () => {}, onCompare = () => {}, onOpenLab = () => {} }) {
  const round = useMemo(() => {
    try { return makeDiscoveryChallenge(seats, date, releaseId); } catch { return null; }
  }, [seats, date, releaseId]);
  const hullEvidence = useMemo(() => makeHullTrailEvidence(currentResults, notionalResults), [currentResults, notionalResults]);
  const regionalOptions = useMemo(() => makeRegionalTrailOptions(seats, date, releaseId), [seats, date, releaseId]);
  const [history, setHistory] = useState(() => privateMode ? [] : readDiscoveryHistory());
  const replay = useRef(null);
  const [challengeChoice, setChallengeChoice] = useState('');
  const [challengeRevealed, setChallengeRevealed] = useState(false);
  const trailKey = `${releaseId || ''}:${date || ''}`;
  const initialTrail = useMemo(() => privateMode ? {} : readDiscoveryTrailProgress()[trailKey] || {}, [trailKey, privateMode]);
  const [hullGuess, setHullGuess] = useState(initialTrail.hullGuess || '');
  const [hullRevealed, setHullRevealed] = useState(Boolean(initialTrail.hullRevealed));
  const [regionalGuess, setRegionalGuess] = useState(initialTrail.regionalGuess || '');
  const [regionalRevealed, setRegionalRevealed] = useState(Boolean(initialTrail.regionalRevealed));
  const [message, setMessage] = useState('');
  const loadedTrailKey = useRef(trailKey);
  const changedHull = hullEvidence.filter((row) => row.changed);
  const changedHullSeat = changedHull[0] || null;
  const regionalAnswer = regionalOptions.length >= 2
    ? regionalOptions.slice().sort((a, b) => a.majority - b.majority)[0] : null;
  const regionalTie = regionalAnswer && regionalOptions.filter((row) => row.majority === regionalAnswer.majority).length > 1;

  useEffect(() => {
    const attempt = replay.current;
    replay.current = null;
    const chosen = attempt?.id === round?.id && round?.options.some(({ id }) => id === attempt?.selectedId) ? attempt?.selectedId : '';
    setChallengeChoice(chosen || '');
    setChallengeRevealed(Boolean(chosen));
  }, [round?.id]);

  useEffect(() => {
    if (loadedTrailKey.current === trailKey) return;
    loadedTrailKey.current = trailKey;
    const saved = initialTrail;
    setHullGuess(saved.hullGuess || '');
    setHullRevealed(Boolean(saved.hullRevealed));
    setRegionalGuess(saved.regionalGuess || '');
    setRegionalRevealed(Boolean(saved.regionalRevealed));
  }, [trailKey, initialTrail]);

  const persistTrailProgress = (patch = {}) => {
    if (privateMode) return;
    saveDiscoveryTrailProgress(releaseId, date, {
      hullGuess, hullRevealed, regionalGuess, regionalRevealed, ...patch,
    });
  };

  const revealChallenge = () => {
    if (!round || !challengeChoice) return;
    setChallengeRevealed(true);
    if (privateMode) return;
    try { setHistory(saveDiscoveryAttempt(round, challengeChoice)); } catch { setHistory(readDiscoveryHistory()); }
  };

  const replayRound = (saved) => {
    if (saved.releaseId !== releaseId) return;
    if (round?.id === saved.id && round.options.some(({ id }) => id === saved.selectedId)) {
      setChallengeChoice(saved.selectedId);
      setChallengeRevealed(true);
    } else {
      replay.current = saved;
      onDateChange(saved.date, releaseId);
    }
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
      'source', 'source_url', 'licence', 'baseline_source', 'baseline_source_url', 'baseline_licence', 'release_sha256',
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
      row.baselineType ? 'UK Parliament Election Results' : '', row.baselineType ? 'https://electionresults.parliament.uk/' : '',
      row.baselineType ? 'Open Parliament Licence v3.0' : '', releaseHash,
    ]));
    setMessage('Sourced findings CSV downloaded with source, licence, method and data release.');
  };

  const compareTrailPlaces = () => {
    const ids = [changedHullSeat?.id, regionalGuess].filter(Boolean);
    if (ids.length >= 2) onCompare(ids);
  };

  const studioProps = { seats, date, releaseId, releaseHash, source, onOpenSeat, onCompare, privateMode };
  if (lesson === 'assignment') return <section className="paper lesson-page">
    <TeachingStudio {...studioProps} assignment={assignment} />
  </section>;

  const chooseHull = (id) => {
    setHullGuess(id);
    persistTrailProgress({ hullGuess: id });
  };
  const chooseRegional = (id) => {
    setRegionalGuess(id);
    persistTrailProgress({ regionalGuess: id });
  };
  const restart = () => {
    setHullGuess('');
    setHullRevealed(false);
    setRegionalGuess('');
    setRegionalRevealed(false);
    setMessage('');
    persistTrailProgress({ hullGuess: '', hullRevealed: false, regionalGuess: '', regionalRevealed: false });
  };

  return <section className="paper lesson-page">
    <div className="lesson-tabs between">
      <div className="summary-switch" role="group" aria-label="Activity">
        {[
          ['round', Compass, 'Daily question'], ['studio', BookOpen, 'Lecturer setup'], ['trail', Route, 'Hull trail'],
        ].map(([key, Icon, label]) => <button key={key} type="button" aria-pressed={lesson === key}
          onClick={() => changeLesson(key)}><Icon />{label}</button>)}
      </div>
      <label className="row">Round date <input type="date" value={date}
        onChange={(e) => { if (e.target.value) { onDateChange(e.target.value, releaseId); setMessage(''); } }} /></label>
    </div>
    {lesson === 'round' && <>
      {round ? <Exercise exercise={round} name="discovery-challenge" choice={challengeChoice} choose={setChallengeChoice}
        revealed={challengeRevealed} reveal={revealChallenge} {...{ onOpenSeat, onCompare, boundaries, releaseHash }} />
        : <p className="hint" role="status">This round needs distinct published values from at least three UK nations. Try a different date.</p>}
      {!privateMode && <div className="lesson-footer">
        <p className="hint">A new question each day, drawn from the declared 2024 results. Your history stays in this browser.</p>
        {history.length > 0 && <details>
          <summary>Past questions ({history.length})</summary>
          {history.map((saved) => <div key={String(saved.id)} className="between">
            <button className="link" type="button" disabled={saved.releaseId !== releaseId} onClick={() => replayRound(saved)}>
              {String(saved.date)} · {String(saved.prompt)}</button>
            <small>{saved.releaseId !== releaseId ? 'Other release' : saved.correct ? 'Correct' : 'Answer viewed'}</small>
          </div>)}
        </details>}
      </div>}
    </>}
    <div hidden={lesson !== 'studio'}><TeachingStudio {...studioProps} /></div>
    {lesson === 'trail' && (hullEvidence.length !== 6 || changedHull.length !== 1
      ? <p className="boundary-warning" role="status">This trail needs all six Hull and East Yorkshire constituencies on the same boundaries and a single change of winner.</p>
      : <>
        <div className="exercise-layout with-map">
          <section className="exercise-choices">
            <h2>1. Which seat changed winning party?</h2>
            <p>Compare the 2019 notional estimate with the 2024 result. Both use the same Hull and East Yorkshire boundaries.</p>
            <AnswerOptions name="hull-trail" label="Choose a Hull or East Yorkshire seat" options={hullEvidence} choice={hullGuess}
              choose={chooseHull} revealed={hullRevealed} lettered answer={changedHullSeat.id} />
            {!hullRevealed && <button className="btn primary" type="button" disabled={!hullGuess}
              onClick={() => { setHullRevealed(true); persistTrailProgress({ hullRevealed: true }); }}><Eye />Check the winners</button>}
          </section>
          <TeachingMap options={hullEvidence} choice={hullGuess} choose={hullRevealed ? null : chooseHull} boundaries={boundaries} regional />
        </div>
        {hullRevealed && <>
          <section className="exercise-results">
            <h3 role="status">{hullGuess === changedHullSeat.id && 'Correct. '}{changedHullSeat.name} changed from {changedHullSeat.baselineWinner} to {changedHullSeat.selectedWinner}.</h3>
            <div className="table-wrap">
              <table>
                <caption className="sr-only">Hull and East Yorkshire winners on 2024 boundaries</caption>
                <thead><tr><th>Constituency</th><th>2019 notional</th><th>2024 declared</th><th className="num">Majority in votes, 2019 → 2024</th></tr></thead>
                <tbody>{hullEvidence.map((row) => <tr key={row.id} className={row.changed ? 'answer-row' : ''}>
                  <th scope="row"><button type="button" className="link" onClick={() => onOpenSeat(row.id)}>{row.name}</button></th>
                  <td>{row.baselineWinner}</td><td>{row.selectedWinner}</td>
                  <td className="num">{number(row.baselineMajority)} → {number(row.selectedMajority)}</td>
                </tr>)}</tbody>
              </table>
            </div>
            <p className="hint">The 2019 figures estimate party totals on the new boundaries. Comparing them with the declared 2024 results cannot tell us why individual voters changed their minds.</p>
          </section>
          {regionalOptions.length < 2 || regionalTie
            ? <p className="hint" role="status">There is no unique smallest majority in the regional sample for this date.</p>
            : <div className="exercise-layout with-map">
              <section className="exercise-choices">
                <h2>2. Which seat outside the area had the smallest 2024 majority?</h2>
                <AnswerOptions name="regional-trail" label="Choose a seat outside East Yorkshire" options={regionalOptions}
                  choice={regionalGuess} choose={chooseRegional} revealed={regionalRevealed} lettered answer={regionalAnswer.id} />
                {!regionalRevealed && <button className="btn primary" type="button" disabled={!regionalGuess}
                  onClick={() => { setRegionalRevealed(true); persistTrailProgress({ regionalRevealed: true }); }}><Eye />Check the margins</button>}
              </section>
              <TeachingMap options={regionalOptions} choice={regionalGuess} choose={regionalRevealed ? null : chooseRegional} boundaries={boundaries} />
            </div>}
          {regionalRevealed && regionalAnswer && !regionalTie && <section className="exercise-results">
            <h3 role="status">{regionalGuess === regionalAnswer.id && 'Correct. '}{regionalAnswer.name} had the smallest majority at {number(regionalAnswer.majority)} votes.</h3>
            <div className="table-wrap">
              <table>
                <caption className="sr-only">Reported 2024 majorities, turnout and electorate</caption>
                <thead><tr><th>Constituency</th><th>Nation</th><th className="num">Majority</th><th className="num">Turnout</th><th className="num">Electorate</th></tr></thead>
                <tbody>{regionalOptions.map((row) => <tr key={row.id} className={row.id === regionalAnswer.id ? 'answer-row' : ''}>
                  <th scope="row"><button type="button" className="link" onClick={() => onOpenSeat(row.id)}>{row.name}</button></th>
                  <td>{row.country}</td><td className="num">{number(row.majority)} votes</td><td className="num">{percentage(row.turnout)}</td><td className="num">{number(row.electorate)}</td>
                </tr>)}</tbody>
              </table>
            </div>
            <h3>3. Follow up with your own comparison</h3>
            <p>Compare {changedHullSeat.name} and {regionalOptions.find((item) => item.id === regionalGuess)?.name}. You can also try a hypothetical change to the voting system in Election Lab.</p>
            <div className="row">
              <button className="btn primary" type="button" onClick={compareTrailPlaces}><ArrowLeftRight />Compare these seats</button>
              <button className="btn" type="button" onClick={exportTrail}><Download />Trail findings CSV</button>
              <button className="btn" type="button" onClick={onOpenLab}>Open Election Lab</button>
            </div>
            {message && <p role="status" className="hint">{message}</p>}
          </section>}
        </>}
        <div className="lesson-footer between">
          <details><summary>Sources, boundaries and method</summary>
            <p>Declared 2024 results · <a href={source?.url || 'https://commonslibrary.parliament.uk/research-briefings/cbp-10009/'} target="_blank" rel="noreferrer">{source?.name || 'House of Commons Library, CBP-10009'}</a></p>
            <p>2019 notional party estimates · <a href="https://electionresults.parliament.uk/" target="_blank" rel="noreferrer">UK Parliament Election Results</a></p>
            <p>2024 constituency boundaries · Open Parliament Licence v3.0 · {releaseId}</p>
            <p>The date and release determine the regional seats. The sample omits unknown majorities and duplicate margin values.</p>
          </details>
          <button type="button" className="link" onClick={restart}><RotateCcw />Restart trail</button>
        </div>
      </>)}
  </section>;
}
