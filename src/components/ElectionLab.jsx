import SwingSweep from './SwingSweep';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ELECTION_LAB_ASSUMPTIONS,
  ELECTION_LAB_MODEL_VERSION,
  ELECTION_LAB_RELEASE_ID,
  allocateDhondt,
  compare2019NotionalWith2024,
  modelFixedVoteDhondt,
} from '../lib/election-lab.mjs';
import {
  ELECTION_LAB_SENSITIVITY_VERSION,
  pinSensitivityRuns,
  runElectionLabSensitivity,
} from '../lib/election-lab-sensitivity.mjs';
import { backtestCarryForward, backtestPollToSeats } from '../lib/backtest';
import { PARTY_SCENARIO_METHOD } from '../lib/multi-party-scenario';
import { HISTORICAL_POLL_REPLAY_VERSION, historicalPollEligibility } from '../lib/polling';
import { downloadHistoricalReplayCsv } from '../lib/election-lab-export.mjs';

import { ActivityNav } from './Workspace';
import { Allocation } from './Allocation';
import RegionalSwing from './RegionalSwing';
import './ElectionLab.css';

const SECTIONS = { systems: 'Voting systems', swing: 'Regional swing', replay: 'Poll replay', guide: 'Guided analysis', bridge: '2019 and 2024' };

const integer = (value) => Number(value).toLocaleString('en-GB');
const percent = (share) => Number.isFinite(share) ? `${(share * 100).toFixed(1)}%` : 'Not reported';
const delta = (value) => `${value > 0 ? '+' : ''}${integer(value)}`;
const HULL_CASE_IDS = ['E14001313', 'E14001314', 'E14001315', 'E14001087', 'E14001127', 'E14001250'];
const EMPTY_STATE = {};
const NOOP = () => {};
const REPLAY_DEFAULT_AS_OF = '2024-07-04';
const REPLAY_BASELINE_ID = '2019-notional-2024';
const REPLAY_TARGET_ID = '2024';
const REPLAY_BASELINE_LABEL = '2019 published notional on 2024 boundaries';
const REPLAY_TARGET_LABEL = 'held-out declared 2024 result';

function replayPollSnapshot(poll) {
  if (!poll) return null;
  return {
    id: poll.id,
    pollster: poll.pollster,
    label: poll.label || '',
    date: poll.date || '',
    fieldworkStart: poll.fieldworkStart || '',
    fieldworkEnd: poll.fieldworkEnd || '',
    publishedDate: poll.publishedDate || '',
    geography: poll.geography || '',
    type: poll.type || '',
    sourceUrl: poll.sourceUrl || '',
    sourceLevel: poll.sourceLevel || '',
    sourceNote: poll.sourceNote || '',
    shares: Object.fromEntries(Object.entries(poll.shares || {}).sort(([a], [b]) => a.localeCompare(b, 'en-GB'))),
    backtest: {
      baselineElectionId: poll.backtest?.baselineElectionId || '',
      targetElectionId: poll.backtest?.targetElectionId || '',
    },
  };
}

function makeReplayPin({ asOf, poll, pollData, manifest }) {
  return {
    version: HISTORICAL_POLL_REPLAY_VERSION,
    releaseId: manifest.releaseId,
    releaseModelVersion: manifest.modelVersion,
    assumptionSetId: manifest.method.id,
    pollArchiveUpdatedAt: pollData?.updatedAt || null,
    asOf,
    geography: 'GB',
    method: PARTY_SCENARIO_METHOD,
    poll: replayPollSnapshot(poll),
  };
}

function sameReplaySnapshot(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
const HAND_EXAMPLE = allocateDhondt([
  { id: 'alpha', label: 'Alpha', votes: 1000 },
  { id: 'beta', label: 'Beta', votes: 500 },
  { id: 'gamma', label: 'Gamma', votes: 300 },
], 5);

const CLASS_STEPS = [
  {
    id: 'frame',
    time: '0–5 minutes',
    title: 'Start with the observed result',
    task: 'Read the release and method labels. Complete this sentence: “The FPTP column is ___. The D’Hondt column is ___.” Which values are observations, and which are produced by a rule applied after the election?',
    answer: 'The 2024 first-past-the-post column is the declared result. The regional D’Hondt column is a counterfactual calculated from the fixed 2024 votes; it is not an observed election result.',
  },
  {
    id: 'national',
    time: '5–12 minutes',
    title: 'Read the national table',
    task: 'Choose three parties. Compare their 2024 vote shares and their FPTP and regional list seats. Rank them once by votes and once by each seat column: which differences stand out?',
    answer: 'A national vote share does not directly set this model’s seats. D’Hondt allocates the existing seat count in each region from votes pooled only within that region.',
  },
  {
    id: 'hand',
    time: '12–23 minutes',
    title: 'Calculate five seats by hand',
    task: 'In groups, divide each list’s votes by 1, 2, 3 and further divisors as needed. Award the next seat to the largest available quotient. Record five winners and explain the exact tie.',
    answer: 'The five awards are Alpha, Alpha, Beta, Alpha, Gamma. The second quotient ties at 500; the documented teaching convention uses the alphabetical list label, so Alpha wins. The result is Alpha 3, Beta 1, Gamma 1.',
    handExample: true,
  },
  {
    id: 'region',
    time: '23–34 minutes',
    title: 'Inspect Yorkshire and The Humber',
    task: 'Compare this region’s fixed valid votes, seat count and list allocation. Explain why a party’s total comes from the full region, not one constituency. Write a two-sentence caption that names the counterfactual and fixed-vote assumption.',
    answer: 'Yorkshire and The Humber has 54 seats and 2,221,947 valid votes. The fixed-vote allocation is Labour 24, Conservative 13, Reform UK 9, Green 4 and Liberal Democrats 4. Each named independent remains its own one-candidate list; Northern Ireland is a separate 18-seat region.',
  },
  {
    id: 'hull',
    time: '34–43 minutes',
    title: 'Compare Hull and East Yorkshire',
    task: 'Use the six-seat table. Count seats where the winning party stays the same, find the boundary with a winner change, then explain why these six seats cannot be described as a separate D’Hondt region.',
    answer: 'Five of the six seats have the same winning party. Kingston upon Hull West and Haltemprice changes from a Conservative 2019 notional winner to a Labour 2024 declared winner. The subset feeds the full 54-seat Yorkshire and The Humber allocation; it has no separate six-seat allocation.',
  },
  {
    id: 'limits',
    time: '43–50 minutes',
    title: 'Name a limit and cite the release',
    task: 'Pair up: state one claim these tables support and one they cannot establish. Finish the exit ticket: “A newsroom can accurately say ___, but should not infer ___.” Name the release and source families.',
    answer: 'The model cannot establish turnout changes, candidate entry, tactical shifts, campaign effects or coalition bargaining. Cite gennytracks-election-lab-v1 and the source links below; unavailable data stays missing, not zero.',
  },
];

const STORY_STEPS = [
  {
    id: 'national',
    time: '1 · Verify the headline',
    title: 'Separate observation from counterfactual',
    task: 'Start with the national table. Keep “2024 declared FPTP” and “fixed-vote regional list D’Hondt” attached to the figures. Which column is observed?',
    answer: 'FPTP is the declared result. Regional D’Hondt is a rule applied to the same published votes after the election; it is not a forecast or result.',
  },
  {
    id: 'region',
    time: '2 · Confirm geography',
    title: 'Check one region and Northern Ireland',
    task: 'Inspect the Yorkshire and The Humber allocation, then open Northern Ireland. Confirm that the 18 NI seats are allocated in their own region and their votes are not pooled with Great Britain.',
    answer: 'The model allocates each region’s existing 2024 seat count separately. Great Britain and Northern Ireland are not interchangeable scopes in the sensitivity workspace.',
  },
  {
    id: 'hull',
    time: '3 · Build the local case',
    title: 'Compare six named boundaries',
    task: 'Use the Hull and East Yorkshire table below to identify a changed winner and five holds. Describe this as a bounded six-seat case, not an electoral region.',
    answer: 'The 2019 values are published notional party support on 2024 boundaries, not declared results from 2019. Kingston upon Hull West and Haltemprice is the changed-winner example.',
  },
  {
    id: 'bridge',
    time: '4 · Check the time comparison',
    title: 'Label 2019 as notional',
    task: 'Read the same-boundary 2019 to 2024 bridge. Keep the phrase “published notional on 2024 boundaries” beside every 2019 comparison.',
    answer: 'The 2019 snapshot is a published model, not constituency declarations on the 2019 boundaries. The bridge compares it with declared 2024 results on the same 2024 codes.',
  },
  {
    id: 'replay',
    time: '5 · Check timing',
    title: 'Check what was public by the cutoff',
    task: 'Compare the fieldwork end date with the pollster publication date. Set the cutoff to 3 July, observe why completed fieldwork is insufficient, then set it to 4 July and compare the mapped poll run with the no-change 2019 notional baseline. Keep the 2024 result in the held-out column.',
    answer: 'Ipsos says fieldwork ran 1–3 July and dates its source page 4 July. There is no publication time, so this is date-level evidence only. The result measures a retrospective poll-to-seat mapping; it cannot establish that the source was public before voting closed or serve as a forecast.',
  },
  {
    id: 'sensitivity',
    time: '6 · Stress-test and export',
    title: 'Compare scenarios and preserve provenance',
    task: 'Run the Yorkshire A/B sensitivity. Check its scope, actual weighted-share match and changed-winner rows. Then copy the share URL and use Export Lab CSV; retain its method, release hash and source columns.',
    answer: 'The scenarios keep 2024 valid vote totals and candidate slates fixed. Report them as sensitivity cases, not predictions. The copied URL pins release, model, inputs and assumptions so the comparison can be replayed.',
  },
];

function hullCaseRows(data) {
  const declared = new Map(data.declared.results.map((seat) => [seat.id, seat]));
  const notional = new Map(data.notional.results.map((seat) => [seat.id, seat]));
  return HULL_CASE_IDS.map((id) => {
    const current = declared.get(id);
    const prior = notional.get(id);
    if (!current || !prior) return null;
    return { id, name: current.name, prior, current };
  }).filter(Boolean);
}

function normalizedSensitivity(input, scope, model, parties) {
  const requestedScope = input?.scope === 'NI' ? 'NI' : (scope === 'NI' ? 'NI' : 'GB');
  const regions = model.regions.filter((region) => requestedScope === 'NI'
    ? region.name === 'Northern Ireland' : region.name !== 'Northern Ireland');
  const candidateFocus = input?.focusRegion;
  const focusRegion = regions.some((region) => region.name === candidateFocus)
    ? candidateFocus
    : (requestedScope === 'NI' ? 'Northern Ireland' : 'Scotland');
  const rawSwing = Number(input?.nationalSwingPoints);
  const rawMultiplier = Number(input?.focusMultiplier);
  return {
    scope: requestedScope,
    party: parties.includes(input?.party) ? input.party : 'Labour',
    nationalSwingPoints: Number.isFinite(rawSwing) ? Math.max(-20, Math.min(20, rawSwing)) : 4,
    focusRegion,
    focusMultiplier: Number.isFinite(rawMultiplier) ? Math.max(1, Math.min(4, rawMultiplier)) : 2,
  };
}

function checkedData(data) {
  const manifest = data?.manifest;
  const declared = data?.declared;
  const notional = data?.notional;
  const geometry = data?.geometry;
  if (!manifest || !declared || !notional || !geometry) return 'The frozen release is incomplete.';
  if (manifest.releaseId !== ELECTION_LAB_RELEASE_ID || manifest.modelVersion !== ELECTION_LAB_MODEL_VERSION) {
    return 'This page needs a different frozen data release or model version than the one pinned in the share link.';
  }
  if (declared.electionId !== '2024' || notional.electionId !== '2019-notional-2024'
    || declared.results?.length !== 650 || notional.results?.length !== 650
    || geometry.type !== 'FeatureCollection' || geometry.features?.length !== 650) {
    return 'The release must contain 650 declared 2024 rows, 650 published 2019 notional rows, and 650 2024 boundaries.';
  }
  const ids = new Set(declared.results.map((seat) => seat.id));
  const notionalIds = new Set(notional.results.map((seat) => seat.id));
  const featureIds = new Set(geometry.features.map((feature) => feature.properties?.id));
  if (ids.size !== 650 || notionalIds.size !== 650 || featureIds.size !== 650
    || notional.results.some((seat) => !ids.has(seat.id))
    || geometry.features.some((feature) => !ids.has(feature.properties?.id))) {
    return 'The notional results or 2024 geometry do not match the frozen 2024 constituency codes.';
  }
  return null;
}


function Guide({ journey, change, step, steps, stepIndex }) {
  const choosePath = (next) => change({ journey: next, journeyStep: 0, region: 'Yorkshire and The Humber' });
  const go = (index) => change({ journeyStep: Number(index),
    ...(steps[index].id === 'region' ? { region: 'Yorkshire and The Humber' } : {}) });
  return <section className="paper lab-section lab-guide" aria-label="Guided analysis">
    <div className="between">
      <div className="choice-row" role="group" aria-label="Learning path">
        <button aria-pressed={journey === 'story'} onClick={() => choosePath('story')}>Build a story</button>
        <button aria-pressed={journey === 'teach'} onClick={() => choosePath('teach')}>Teach a class</button>
      </div>
      <div className="row lab-steps">
        <label><span className="sr-only">Guide step</span>
          <select value={stepIndex} onChange={(event) => go(event.target.value)}>
            {steps.map((s, index) => <option key={s.id} value={index}>{index + 1}. {s.title}</option>)}
          </select>
        </label>
        <button className="btn" disabled={stepIndex === 0} onClick={() => go(stepIndex - 1)}>Previous step</button>
        {stepIndex < steps.length - 1 ? <button className="btn primary" onClick={() => go(stepIndex + 1)}>Next step</button> :
          <button className="btn" onClick={() => go(0)}>Start again</button>}
      </div>
    </div>
    <div className="between"><h2>{step.title}</h2><span className="hint">{journey === 'teach' ? step.time : 'Step ' + (stepIndex + 1) + ' of ' + steps.length}</span></div>
    <p>{step.task}</p>
    {step.handExample && <div className="table-wrap lab-hand-inputs">
      <table className="lab-table">
        <caption>Allocate five seats across these three lists</caption>
        <thead><tr><th scope="col">List</th><th scope="col" className="num">Votes</th></tr></thead>
        <tbody>{HAND_EXAMPLE.map((item) => <tr key={item.id}><th scope="row">{item.label}</th><td className="num">{integer(item.votes)}</td></tr>)}</tbody>
      </table>
    </div>}
    <details key={journey + stepIndex} className="lab-answer">
      <summary>{journey === 'teach' ? 'Lecturer notes and answer' : 'Reporting notes'}</summary>
      <p>{step.answer}</p>
      {step.handExample && <>
        <p>The winning quotients are 1,000 (Alpha), 500 (Alpha wins the exact tie), 500 (Beta), 333.33 (Alpha) and 300 (Gamma).</p>
        <p>{HAND_EXAMPLE.map((item) => item.label + ' ' + item.seats).join(' · ')}</p>
      </>}
    </details>
  </section>;
}

function HullCase({ caseRows, onAddToCompare }) {
  return <section className="paper lab-section" id="lab-hull-case" aria-labelledby="lab-hull-heading">
    <h2 id="lab-hull-heading">Hull and East Yorkshire</h2>
    <p className="lab-note">These six seats are part of Yorkshire and The Humber. The published 2019 estimates use 2024 boundaries.</p>
    <div className="table-wrap">
      <table className="lab-table lab-hull-table">
        <caption className="sr-only">Winner shares in the 2019 notional and declared 2024 results</caption>
        <thead><tr><th scope="col">Constituency</th><th scope="col">2019 notional</th><th scope="col">2024 declared</th><th scope="col">Winner</th><th scope="col">Brief</th></tr></thead>
        <tbody>{caseRows.map(({ id, name, prior, current }) => (
          <tr key={id}><th scope="row">{name}</th><td>{prior.partyGroup} · {percent(prior.winnerShare)}</td>
            <td>{current.partyGroup} · {percent(current.winnerShare)}</td><td>{prior.partyGroup === current.partyGroup ? 'Held' : 'Changed'}</td>
            <td><button type="button" className="link" aria-label={'Add ' + name + ' to Compare'} onClick={() => onAddToCompare(id)}>Compare</button></td></tr>
        ))}</tbody>
      </table>
    </div>
  </section>;
}

function YearBridge({ bridge }) {
  const [all, setAll] = useState(false);
  return <section className="paper lab-section" id="lab-2019-bridge" aria-labelledby="lab-bridge-heading">
    <div className="section-line">
      <h2 id="lab-bridge-heading">2019 and 2024 on the same boundaries</h2>
      <button className="btn" aria-pressed={all} onClick={() => setAll(!all)}>{all ? 'Show parties with seats' : 'Show all parties'}</button>
    </div>
    <p className="lab-note">The 2019 figures estimate party support in the 650 constituencies used in 2024. Only the 2024 column contains declared results.</p>
      <div className="table-wrap">
            <table className="lab-table lab-bridge-table">
              <caption className="sr-only">Party votes and seats in the published 2019 notional snapshot and declared 2024 results on 2024 constituency boundaries</caption>
              <thead><tr><th scope="col">Party</th><th scope="col" className="num">2019 est. share</th><th scope="col" className="num">2019 est. seats</th><th scope="col" className="num">2024 share</th><th scope="col" className="num">2024 seats</th><th scope="col" className="num">Seat change</th></tr></thead>
              <tbody>{bridge.filter((row) => all || row.declared2024Seats || row.notional2019Seats).map((party) => (
                <tr key={party.party}>
                  <th scope="row">{party.party}</th>
                  <td className="num">{percent(party.notional2019VoteShare)}</td>
                  <td className="num">{integer(party.notional2019Seats)}</td>
                  <td className="num">{percent(party.declared2024VoteShare)}</td>
                  <td className="num">{integer(party.declared2024Seats)}</td>
                  <td className="num">{delta(party.seatChange)}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr><th scope="row">All seats</th><td className="num">100.0%</td><td className="num">650</td><td className="num">100.0%</td><td className="num">650</td><td className="num">—</td></tr></tfoot>
            </table>
          </div>
  </section>;
}

export default function ElectionLab({
  data,
  status = 'loading',
  error,
  pollsData = null,
  pollsStatus = 'idle',
  pollsError,
  state = EMPTY_STATE,
  onStateChange = NOOP,
  onAddToCompare = NOOP,
  researchReleaseId, researchReleaseHash,
}) {
  const integrityError = useMemo(() => checkedData(data), [data]);
  const model = useMemo(() => {
    if (integrityError || !data?.declared?.results) return null;
    try { return modelFixedVoteDhondt(data.declared.results); } catch (cause) { return { error: cause.message }; }
  }, [data, integrityError]);
  const bridge = useMemo(() => {
    if (integrityError || !data?.notional || !data?.declared) return [];
    try { return compare2019NotionalWith2024(data.notional, data.declared); } catch { return []; }
  }, [data, integrityError]);
  const section = Object.hasOwn(SECTIONS, state.section) ? state.section : state.journey ? 'guide' : 'systems';
  const journey = state.journey === 'teach' ? 'teach' : 'story';
  const steps = journey === 'story' ? STORY_STEPS : CLASS_STEPS;
  const stepIndex = Number.isInteger(state.journeyStep) ? Math.max(0, Math.min(steps.length - 1, state.journeyStep)) : 0;
  const step = steps[stepIndex];
  const activity = section === 'guide' ? step.id : section;
  const partyOptions = useMemo(() => (model?.parties || []).map((party) => party.party), [model]);
  const swingKey = JSON.stringify([state.sensitivity?.scope, state.sensitivity?.party, state.sensitivity?.nationalSwingPoints,
    state.sensitivity?.focusRegion, state.sensitivity?.focusMultiplier]);
  const sensitivityConfig = useMemo(() => model?.regions
    ? normalizedSensitivity(state.sensitivity, state.sensitivity?.scope, model, partyOptions)
    : { scope: 'GB', party: 'Labour', nationalSwingPoints: 4, focusRegion: 'Scotland', focusMultiplier: 2 },
  [model, partyOptions, swingKey]);
  const sensitivity = useMemo(() => {
    if (!model?.regions || !data?.declared?.results) return null;
    try { return runElectionLabSensitivity(data.declared.results, sensitivityConfig); } catch { return null; }
  }, [data, model, sensitivityConfig]);
  const datePin = state.historicalReplay?.asOf;
  const validDate = /^2024-\d{2}-\d{2}$/.test(datePin) && datePin <= REPLAY_DEFAULT_AS_OF
    && Number.isFinite(Date.parse(datePin)) && new Date(datePin).toISOString().slice(0, 10) === datePin;
  const replayDate = validDate ? datePin : REPLAY_DEFAULT_AS_OF;
  const replayCandidates = useMemo(() => (pollsData?.polls || []).filter((poll) => (
    poll.backtest?.targetElectionId === REPLAY_TARGET_ID
  )), [pollsData]);
  const replayEligibilityRows = useMemo(() => replayCandidates.map((poll) => ({
    poll,
    eligibility: historicalPollEligibility(poll, { asOf: replayDate, geography: 'GB' }),
  })), [replayCandidates, replayDate]);
  const eligibleReplayPoll = replayEligibilityRows.find((row) => row.eligibility.eligible)?.poll || null;
  const replayPin = state.historicalReplay;
  const pinnedPoll = replayPin?.poll
    ? replayCandidates.find((poll) => poll.id === replayPin.poll.id
      && historicalPollEligibility(poll, { asOf: replayDate, geography: 'GB' }).eligible
      && sameReplaySnapshot(replayPollSnapshot(poll), replayPin.poll)) || null
    : null;
  const replayPinError = replayPin && (
    !validDate || replayPin.version !== HISTORICAL_POLL_REPLAY_VERSION
    || replayPin.releaseId !== data?.manifest?.releaseId
    || replayPin.releaseModelVersion !== data?.manifest?.modelVersion
    || replayPin.assumptionSetId !== data?.manifest?.method?.id
    || replayPin.geography !== 'GB'
    || replayPin.method !== PARTY_SCENARIO_METHOD
    || (pollsStatus === 'ready' && replayPin.pollArchiveUpdatedAt !== (pollsData?.updatedAt || null))
    || (pollsStatus === 'ready' && replayPin.poll && !pinnedPoll)
  ) ? 'This shared replay is pinned to a different release, poll archive, input snapshot, or model. It has not been silently updated.' : '';
  const selectedReplayPoll = pollsStatus === 'ready' && !replayPinError
    ? (replayPin ? pinnedPoll : eligibleReplayPoll) : null;
  const replayScores = useMemo(() => {
    if (activity !== 'replay' || !selectedReplayPoll || !data?.notional?.results || !data?.declared?.results) return null;
    try {
      const options = {
        geography: 'GB',
        baselineElection: { id: REPLAY_BASELINE_ID, label: REPLAY_BASELINE_LABEL },
        targetElection: { id: REPLAY_TARGET_ID, label: REPLAY_TARGET_LABEL },
        method: PARTY_SCENARIO_METHOD,
      };
      return {
        baseline: backtestCarryForward(data.notional.results, data.declared.results, options),
        poll: backtestPollToSeats(data.notional.results, data.declared.results, selectedReplayPoll, options),
      };
    } catch (cause) {
      return { error: cause.message };
    }
  }, [data, selectedReplayPoll, activity]);
  const caseRows = useMemo(() => data?.declared?.results && data?.notional?.results ? hullCaseRows(data) : [], [data]);
  const sensitivityPin = useMemo(() => sensitivity
    ? pinSensitivityRuns(sensitivity, data.manifest.releaseId, data.manifest.modelVersion)
    : null, [sensitivity, data]);

  useEffect(() => {
    if (!sensitivityPin || state.releaseId !== data?.manifest?.releaseId
      || state.modelVersion !== data?.manifest?.modelVersion
      || state.assumptionSetId !== data.manifest.method.id
      || (state.sensitivity && (state.sensitivity.modelVersion !== ELECTION_LAB_SENSITIVITY_VERSION
        || state.sensitivity.releaseId !== data.manifest.releaseId
        || state.sensitivity.baseModelVersion !== data.manifest.modelVersion))) return;
    const updateSensitivity = JSON.stringify(state.sensitivity) !== JSON.stringify(sensitivityPin);
    const updateReplayPin = pollsStatus === 'ready' && !state.historicalReplay;
    if (!updateSensitivity && !updateReplayPin) return;
    const currentReplayRows = (pollsData?.polls || []).filter((poll) => (
      poll.backtest?.targetElectionId === REPLAY_TARGET_ID
    ));
    const defaultPoll = currentReplayRows.find((poll) => historicalPollEligibility(poll, {
      asOf: REPLAY_DEFAULT_AS_OF,
      geography: 'GB',
    }).eligible) || null;
    onStateChange({
      ...state,
      ...(updateSensitivity ? { sensitivity: sensitivityPin } : {}),
      ...(updateReplayPin ? { historicalReplay: makeReplayPin({
        asOf: REPLAY_DEFAULT_AS_OF,
        poll: defaultPoll,
        pollData: pollsData,
        manifest: data.manifest,
      }) } : {}),
    });
  }, [data, onStateChange, pollsData, pollsStatus, sensitivityPin, state]);

  if (status === 'loading' || status === 'idle') return <p className="lab-loading" role="status">Opening the 2024 Election Lab release…</p>;
  if (status === 'error') return <p className="lab-error" role="alert">The Election Lab data could not be loaded: {error?.message || 'network error'}.</p>;
  if (integrityError || model?.error) return <p className="lab-error" role="alert">Election Lab data check failed: {integrityError || model?.error}</p>;

  const { manifest } = data;
  const region = state.region === 'UK' || model.regions.some((item) => item.name === state.region) ? (state.region || 'UK') : 'UK';
  const dataComparison = manifest.reconciliation;
  const hasSensitivityPin = Boolean(state.sensitivity);
  const pinIsCurrent = state.releaseId === manifest.releaseId
    && state.modelVersion === manifest.modelVersion
    && state.assumptionSetId === manifest.method.id
    && (!hasSensitivityPin || (state.sensitivity.releaseId === manifest.releaseId
      && state.sensitivity.baseModelVersion === manifest.modelVersion
      && state.sensitivity.modelVersion === ELECTION_LAB_SENSITIVITY_VERSION));
  const replayPartyRows = replayScores && !replayScores.error
    ? [...new Set([
      ...replayScores.baseline.metrics.seatCounts.map((row) => row.party),
      ...replayScores.poll.metrics.seatCounts.map((row) => row.party),
    ])].sort((a, b) => a.localeCompare(b, 'en-GB')).map((party) => ({
      party,
      baseline: replayScores.baseline.metrics.seatCounts.find((row) => row.party === party),
      poll: replayScores.poll.metrics.seatCounts.find((row) => row.party === party),
    })) : [];

  const applyLabState = (patch) => onStateChange({
    ...state,
    releaseId: manifest.releaseId,
    modelVersion: manifest.modelVersion,
    assumptionSetId: manifest.method.id,
    ...patch,
  });
  const updateReplayDate = (event) => {
    const asOf = event.target.value || REPLAY_DEFAULT_AS_OF;
    if (asOf < '2024-01-01' || asOf > REPLAY_DEFAULT_AS_OF) return;
    const poll = replayCandidates.find((candidate) => historicalPollEligibility(candidate, {
      asOf,
      geography: 'GB',
    }).eligible) || null;
    applyLabState({ historicalReplay: makeReplayPin({ asOf, poll, pollData: pollsData, manifest }) });
  };
  const applySensitivity = (nextConfig) => {
    const nextResult = runElectionLabSensitivity(data.declared.results, nextConfig);
    applyLabState({ sensitivity: pinSensitivityRuns(nextResult, manifest.releaseId, manifest.modelVersion) });
  };

  if (!pinIsCurrent) return <div className="lab-error paper" role="alert">
    <p>{state.invalid ? 'This Election Lab link is incomplete or unreadable. Ask the sender for the full link.' :
      'This link uses a different data release, model, or assumption set. Results are hidden to preserve the original analysis.'}</p>
    <button className="btn" onClick={() => applyLabState({ invalid: undefined, sensitivity: sensitivityPin, historicalReplay: null })}>Open the available v1 model</button>
  </div>;

  return <div className="election-lab analysis-stack">
    <ActivityNav label="Lab activity" sections={SECTIONS} current={section}
      onChange={(next) => applyLabState({ section: next })} />
    {section === 'guide' && <Guide journey={journey} stepIndex={stepIndex} step={step} steps={steps} change={applyLabState} />}
    {['systems', 'frame', 'national', 'region'].includes(activity) && <Allocation model={model} region={region}
      onRegion={(next) => applyLabState({ region: next })} guide={section === 'guide' ? (activity === 'region' ? 'region' : 'national') : undefined} />}
    {['swing', 'sensitivity'].includes(activity) && <>
      <RegionalSwing model={model} result={sensitivity} config={sensitivityConfig} apply={applySensitivity} />
      <details className="cohort-disclosure"><summary>Swing range experiment · Plus</summary>
        <SwingSweep seats={data.declared.results} releaseId={researchReleaseId} hash={researchReleaseHash} />
      </details>
    </>}
    {activity === 'hull' && <HullCase caseRows={caseRows} onAddToCompare={onAddToCompare} />}
    {activity === 'bridge' && <YearBridge bridge={bridge} />}
    {activity === 'replay' && <section className="paper lab-section lab-historical-replay" id="lab-historical-replay">
      <div className="section-line">
        <h2>What was available before the result?</h2>
        <label className="row">Replay as-of date
          <input id="lab-replay-asof" type="date" min="2024-01-01" max="2024-07-04" value={replayDate} onChange={updateReplayDate} />
        </label>
      </div>
      <p className="lab-note">Both fieldwork and the source publication date must fall on or before the chosen day.
        Test the final GB voting-intention poll against a baseline of 2019 estimates on 2024 boundaries.</p>
          {pollsStatus === 'loading' && <p role="status" className="lab-note">Loading the dated poll archive.</p>}
          {pollsStatus === 'idle' && <p role="status" className="lab-note">The dated poll archive has not been loaded for this view.</p>}
          {pollsStatus === 'error' && <p role="alert" className="lab-error">The dated poll archive could not be loaded: {pollsError?.message || 'network error'}.</p>}
          {replayPinError && <div className="lab-error" role="alert">
            <p>{replayPinError}</p>
            <button type="button" className="lab-secondary-action" onClick={() => {
              const poll = replayEligibilityRows.find((row) => row.eligibility.eligible)?.poll || null;
              applyLabState({ historicalReplay: makeReplayPin({ asOf: replayDate, poll, pollData: pollsData, manifest }) });
            }}>Pin to the available replay data</button>
          </div>}

          {pollsStatus === 'ready' && !replayPinError && <>
            {replayCandidates.length > 0 ? <div className="table-wrap">
              <table className="lab-table lab-replay-availability">
                <caption>Archived 2024 poll candidates and date-level eligibility for {replayDate}</caption>
                <thead><tr><th scope="col">Poll</th><th scope="col">Geography</th><th scope="col">Fieldwork ended</th><th scope="col">Source page date</th><th scope="col">Eligibility</th></tr></thead>
                <tbody>{replayEligibilityRows.map(({ poll, eligibility }) => (
                  <tr key={poll.id}>
                    <th scope="row">{poll.pollster} — {poll.label || poll.id}{poll.sourceUrl ? <small><a href={poll.sourceUrl} target="_blank" rel="noreferrer">Open pollster source</a></small> : null}</th>
                    <td>{poll.geography || 'Not reported'}</td>
                    <td>{eligibility.fieldworkEnd || 'Not verified'}</td>
                    <td>{eligibility.publishedDate || 'Not verified'}</td>
                    <td>{eligibility.eligible ? 'Eligible by date' : `Excluded: ${eligibility.reasons.join('; ')}`}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div> : <p className="lab-note" role="status">No archived poll is matched to the pinned 2019-notional-to-2024 comparison. No model run is produced; missing input is not set to zero.</p>}

            {selectedReplayPoll && <>

      <p className="lab-note">Ipsos finished fieldwork on {selectedReplayPoll.fieldworkEnd}. The source gives a publication date of {selectedReplayPoll.publishedDate} without a time.
        We cannot tell if the poll was public before voting closed.</p>
      <details className="lab-method"><summary>Reported poll shares and source note</summary>
              <div className="table-wrap">
                <table className="lab-table lab-replay-inputs">
                  <caption>Reported Ipsos voting-intention inputs actually admitted to this replay</caption>
                  <thead><tr><th scope="col">Reported category</th><th scope="col" className="num">Poll share</th></tr></thead>
                  <tbody>{Object.entries(selectedReplayPoll.shares).map(([party, share]) => (
                    <tr key={party}><th scope="row">{party}</th><td className="num">{Number(share).toFixed(1)}%</td></tr>
                  ))}</tbody>
                  <tfoot><tr><th scope="row">Source total after rounding</th><td className="num">{Object.values(selectedReplayPoll.shares).reduce((sum, share) => sum + Number(share), 0).toFixed(1)}%</td></tr></tfoot>
                </table>
              </div>
              <p className="lab-note">Source note: {selectedReplayPoll.sourceNote || 'No additional source note recorded.'} Inputs use the Ipsos GB voting-intention shares, not an MRP seat estimate.</p>
      </details>
            </>}

            {!selectedReplayPoll && replayCandidates.length > 0 && <p className="lab-note" role="status">
              {replayDate === '2024-07-03'
                ? 'No poll is eligible on 3 July: Ipsos completed fieldwork that day, but its source page is dated 4 July. Completed interviews are not treated as a public poll. No replay is run.'
                : `No source-verified GB poll matched the published-date and fieldwork cutoff for ${replayDate}. No replay is run and no missing value is treated as zero.`}
            </p>}

            {replayScores?.error && <p className="lab-error" role="alert">The replay could not be scored with the pinned baseline and target: {replayScores.error}.</p>}
            {selectedReplayPoll && replayScores && !replayScores.error && <>
              <div className="table-wrap">
                <table className="lab-table lab-replay-scores">
                  <caption>Model error across 632 seats in Great Britain</caption>
                  <thead><tr><th scope="col">Run</th><th scope="col" className="num">Mean local share error</th><th scope="col" className="num">Mean absolute party seat error</th><th scope="col" className="num">Total absolute party seat error</th></tr></thead>
                  <tbody>
                    <tr><th scope="row">2019 notional shares unchanged</th><td className="num">{percent(replayScores.baseline.metrics.meanAbsoluteLocalPartyShareError)} per party/seat</td><td className="num">{replayScores.baseline.metrics.meanAbsolutePartySeatError.toFixed(1)}</td><td className="num">{integer(replayScores.baseline.metrics.totalAbsolutePartySeatError)}</td></tr>
                    <tr><th scope="row">Ipsos · uniform local change</th><td className="num">{percent(replayScores.poll.metrics.meanAbsoluteLocalPartyShareError)} per party/seat</td><td className="num">{replayScores.poll.metrics.meanAbsolutePartySeatError.toFixed(1)}</td><td className="num">{integer(replayScores.poll.metrics.totalAbsolutePartySeatError)}</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="table-wrap">
                <table className="lab-table lab-replay-seat-errors">
                  <caption>Declared 2024 seats and model errors</caption>
                  <thead><tr><th scope="col">Party</th><th scope="col" className="num">Baseline</th><th scope="col" className="num">Declared</th><th scope="col" className="num">Baseline error</th><th scope="col" className="num">Poll model</th><th scope="col" className="num">Poll error</th></tr></thead>
                  <tbody>{replayPartyRows.map(({ party, baseline, poll }) => (
                    <tr key={party}><th scope="row">{party}</th><td className="num">{integer(baseline?.projected || 0)}</td><td className="num">{integer(baseline?.actual ?? poll?.actual ?? 0)}</td><td className="num">{delta(baseline?.error || 0)}</td><td className="num">{integer(poll?.projected || 0)}</td><td className="num">{delta(poll?.error || 0)}</td></tr>
                  ))}</tbody>
                </table>
              </div>

      <p className="lab-note">The local error averages the absolute difference between modelled and declared party shares.
        The seat errors compare totals for the same 632 constituencies in Great Britain.</p>
              <button type="button" className="btn primary" onClick={() => downloadHistoricalReplayCsv({
                manifest,
                asOf: replayDate,
                geography: 'GB',
                replayVersion: HISTORICAL_POLL_REPLAY_VERSION,
                pollArchiveUpdatedAt: pollsData?.updatedAt,
                pollArchiveProvider: pollsData?.provider,
                baselineRun: replayScores.baseline,
                pollRun: replayScores.poll,
                poll: selectedReplayPoll,
              })}>Download sourced replay CSV</button>
              <details className="lab-method lab-replay-method"><summary>Replay method, provenance pins and limitations</summary>
                <p>Data release {manifest.releaseId}; frozen release model {manifest.modelVersion}; replay method {HISTORICAL_POLL_REPLAY_VERSION}; poll archive updated {pollsData?.updatedAt || 'date unavailable'}; poll snapshot {selectedReplayPoll.id}; source publication date {selectedReplayPoll.publishedDate}; fieldwork end {selectedReplayPoll.fieldworkEnd}; allocation method {PARTY_SCENARIO_METHOD}.</p>
                <p>The baseline carries the published 2019-notional local party shares forward unchanged. The poll run maps reported national shares into the baseline's party universe, splits the combined SNP/Plaid Cymru category in proportion to baseline support, and normalises the source's rounded 101% total to 100%. The existing uniform local percentage-point method changes only parties present on the 2019-notional ballot; missing source categories are not observations and are not treated as zero.</p>
                <p>The 2024 declared release is passed only as the held-out scoring target; it does not supply the poll vector or the replay's constituency changes. Same-day publication time is unverified, and the date-level source does not prove the poll was available before polling closed. The comparison is for research and teaching, not a forecast or a general performance estimate.</p>
                <p>Poll source: <a href={selectedReplayPoll.sourceUrl} target="_blank" rel="noreferrer">{selectedReplayPoll.pollster} source page</a>. The page gives 4 July 2024 and fieldwork 1–3 July 2024, but no publication time. The result and baseline reuse terms remain in the frozen release manifest.</p>
              </details>
            </>}
          </>}

    </section>}
    <details className="lab-method paper" id="lab-method" key={activity} open={activity === 'limits'}>
      <summary>Method, caveats, release and sources</summary>
      <p>{manifest.method.name}. The nine English regions, Wales, Scotland and Northern Ireland each allocate their own 2024 seat count.
        The model resolves exact ties alphabetically, then by list ID. This teaching convention has no statutory status.</p>
      <ul>{ELECTION_LAB_ASSUMPTIONS.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
      <p>The {dataComparison.notional2019.seatCount} notional results use 2024 boundaries. Invalid-vote totals are reported for {integer(dataComparison.notional2019.invalidVoteCoverageSeats)} seats. Missing entries stay blank.</p>
      <p>Release {manifest.releaseId} · model {manifest.modelVersion} · commit {manifest.sourceRepositoryCommit}.</p>
      <ul className="lab-sources">{manifest.sources.map((source) => (
        <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.name}</a><span>{source.attribution} · {source.license}</span></li>
      ))}</ul>
      <p>Frozen v1 notes are attributed to <a href="https://en.wikipedia.org/w/index.php?title=List_of_MPs_elected_in_the_2024_United_Kingdom_general_election&oldid=1234328213" target="_blank" rel="noreferrer">Wikipedia contributors (13 July 2024)</a> under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>; see <a href={import.meta.env.BASE_URL+'data/lab-releases/v1/ATTRIBUTION.md'}>archive attribution</a>. Contains Parliamentary information licensed under the Open Parliament Licence v3.0.</p>
      <p>Keep the source links, licence attribution and release ID with your extracts. Identify changes and check each source’s terms before reuse.</p>
    </details>
  </div>;
}
