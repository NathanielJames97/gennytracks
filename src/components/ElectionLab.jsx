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
import './ElectionLab.css';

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
const PHONE_SWING_EXAMPLES = [
  { region: 'Scotland', label: 'Scotland focus' },
  { region: 'Yorkshire and The Humber', label: 'Yorkshire focus' },
];

const CLASS_STEPS = [
  {
    id: 'frame',
    time: '0–5 minutes',
    title: 'Start with the observed result',
    task: 'Read the release and method labels. Complete this sentence: “The 2024 column is ___; the D’Hondt column is ___.” Which values are observations, and which are produced by a rule applied after the election?',
    answer: 'The 2024 first-past-the-post column is the declared result. The regional D’Hondt column is a counterfactual calculated from the fixed 2024 votes; it is not an observed election result.',
    link: '#lab-seat-counterfactual',
    linkLabel: 'Open the 2024 seat table',
  },
  {
    id: 'national',
    time: '5–12 minutes',
    title: 'Read the national table',
    task: 'Choose three parties. Compare their 2024 vote shares and their FPTP and regional list seats. Rank them once by votes and once by each seat column: which differences stand out?',
    answer: 'A national vote share does not directly set this model’s seats. D’Hondt allocates the existing seat count in each region from votes pooled only within that region.',
    link: '#lab-seat-counterfactual',
    linkLabel: 'Compare the national totals',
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
    link: '#lab-region-detail',
    linkLabel: 'Open regional allocations',
  },
  {
    id: 'hull',
    time: '34–43 minutes',
    title: 'Compare Hull and East Yorkshire',
    task: 'Use the six-seat table. Count seats where the named winner stays the same, find the boundary with a winner change, then explain why these six seats cannot be described as a separate D’Hondt region.',
    answer: 'Five of the six seats have the same named winner. Kingston upon Hull West and Haltemprice changes from a Conservative 2019 notional winner to a Labour 2024 declared winner. The subset feeds the full 54-seat Yorkshire and The Humber allocation; it has no separate six-seat allocation.',
    link: '#lab-hull-case',
    linkLabel: 'Open the six-seat case table',
  },
  {
    id: 'limits',
    time: '43–50 minutes',
    title: 'Name a limit and cite the release',
    task: 'Pair up: state one claim these tables support and one they cannot establish. Finish the exit ticket: “A newsroom can accurately say ___, but should not infer ___.” Name the release and source families.',
    answer: 'The model cannot establish turnout changes, candidate entry, tactical shifts, campaign effects or coalition bargaining. Cite gennytracks-election-lab-v1 and the source links below; unavailable data stays missing, not zero.',
    link: '#lab-method',
    linkLabel: 'Open method and sources',
  },
];

const STORY_STEPS = [
  {
    id: 'national',
    time: '1 · Verify the headline',
    title: 'Separate observation from counterfactual',
    task: 'Start with the national table. Keep “2024 declared FPTP” and “fixed-vote regional list D’Hondt” attached to the figures. Which column is observed?',
    answer: 'FPTP is the declared result. Regional D’Hondt is a rule applied to the same published votes after the election; it is not a forecast or result.',
    link: '#lab-seat-counterfactual',
    linkLabel: 'Check the national totals',
  },
  {
    id: 'region',
    time: '2 · Confirm geography',
    title: 'Check one region and Northern Ireland',
    task: 'Inspect the Yorkshire and The Humber allocation, then open Northern Ireland. Confirm that the 18 NI seats are allocated in their own region and their votes are not pooled with Great Britain.',
    answer: 'The model allocates each region’s existing 2024 seat count separately. Great Britain and Northern Ireland are not interchangeable scopes in the sensitivity workspace.',
    link: '#lab-region-detail',
    linkLabel: 'Open regional allocations',
  },
  {
    id: 'hull',
    time: '3 · Build the local case',
    title: 'Compare six named boundaries',
    task: 'Use the Hull and East Yorkshire table below to identify a changed winner and five holds. Describe this as a bounded six-seat case, not an electoral region.',
    answer: 'The 2019 values are published notional party support on 2024 boundaries, not declared results from 2019. Kingston upon Hull West and Haltemprice is the changed-winner example.',
    link: '#lab-hull-case',
    linkLabel: 'Open the six-seat case table',
  },
  {
    id: 'bridge',
    time: '4 · Check the time comparison',
    title: 'Label 2019 as notional',
    task: 'Read the same-boundary 2019 to 2024 bridge. Keep the phrase “published notional on 2024 boundaries” beside every 2019 comparison.',
    answer: 'The 2019 snapshot is a published model, not constituency declarations on the 2019 boundaries. The bridge compares it with declared 2024 results on the same 2024 codes.',
    link: '#lab-2019-bridge',
    linkLabel: 'Open the same-boundary bridge',
  },
  {
    id: 'replay',
    time: 'Step 5 of 6',
    title: 'Check what was public by the cutoff',
    task: 'Compare the fieldwork end date with the pollster publication date. Set the cutoff to 3 July, observe why completed fieldwork is insufficient, then set it to 4 July and compare the mapped poll run with the no-change 2019 notional baseline. Keep the 2024 result in the held-out column.',
    answer: 'Ipsos says fieldwork ran 1–3 July and dates its source page 4 July. There is no publication time, so this is date-level evidence only. The result measures a retrospective poll-to-seat mapping; it cannot establish that the source was public before voting closed or serve as a forecast.',
    link: '#lab-historical-replay',
    linkLabel: 'Open the as-of replay',
  },
  {
    id: 'sensitivity',
    time: '5 · Stress-test and export',
    title: 'Compare scenarios and preserve provenance',
    task: 'Run the Yorkshire A/B sensitivity. Check its scope, actual weighted-share match and changed-winner rows. Then copy the share URL and use Export Lab CSV; retain its method, release hash and source columns.',
    answer: 'The scenarios keep 2024 votes and candidate slates fixed. Report them as sensitivity cases, not predictions. The copied URL pins release, model, inputs and assumptions so the comparison can be replayed.',
    link: '#lab-sensitivity',
    linkLabel: 'Open the A/B workspace',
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

function sortSensitivity(rows, key, direction) {
  const value = (row) => {
    if (key === 'name') return row.name;
    if (key === 'region') return row.region;
    if (key === 'before') return row.before.marginPoints;
    if (key === 'a') return row.a.marginPoints;
    if (key === 'b') return row.b.marginPoints;
    if (key === 'reason') return row.reason;
    if (key === 'flip') return Number(row.aFlip || row.bFlip || row.a.winner !== row.b.winner);
    return Math.max(row.a.marginPoints, row.b.marginPoints);
  };
  return [...rows].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    const result = typeof left === 'string' ? left.localeCompare(right, 'en-GB') : left - right;
    return (direction === 'desc' ? -result : result) || a.name.localeCompare(b.name, 'en-GB');
  });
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

function RegionalTable({ model, region }) {
  if (region === 'UK') {
    return (
      <div className="lab-table-wrap">
        <table className="lab-table lab-region-table">
          <caption>2024 seats allocated region by region with fixed votes and the D’Hondt rule</caption>
          <thead><tr><th scope="col">Electoral region</th><th scope="col" className="num">Seats</th><th scope="col" className="num">Valid votes</th><th scope="col" className="num">Seats allocated</th></tr></thead>
          <tbody>{model.regions.map((row) => (
            <tr key={row.name}><th scope="row">{row.name}</th><td className="num">{integer(row.seats)}</td><td className="num">{integer(row.validVotes)}</td><td className="num">{integer(row.allocatedSeats)}</td></tr>
          ))}</tbody>
          <tfoot><tr><th scope="row">United Kingdom</th><td className="num">{integer(model.totalSeats)}</td><td className="num">{integer(model.totalValidVotes)}</td><td className="num">{integer(model.totalAllocatedSeats)}</td></tr></tfoot>
        </table>
      </div>
    );
  }

  const selected = model.regions.find((item) => item.name === region);
  if (!selected) return <p className="lab-note" role="status">Choose one of the 12 frozen regions.</p>;
  return (
    <div className="lab-table-wrap">
      <table className="lab-table lab-allocation-table">
        <caption>{selected.name}: each list’s fixed 2024 votes and regional D’Hondt allocation</caption>
        <thead><tr><th scope="col">Party list or independent candidate</th><th scope="col" className="num">Fixed votes</th><th scope="col" className="num">Vote share</th><th scope="col" className="num">D’Hondt seats</th></tr></thead>
        <tbody>{selected.allocations.map((list) => (
          <tr key={list.id}>
            <th scope="row">{list.label}</th>
            <td className="num">{integer(list.votes)}</td>
            <td className="num">{percent(list.voteShare)}</td>
            <td className="num">{integer(list.seats)}</td>
          </tr>
        ))}</tbody>
        <tfoot><tr><th scope="row">Region total</th><td className="num">{integer(selected.validVotes)}</td><td className="num">100.0%</td><td className="num">{integer(selected.allocatedSeats)} / {integer(selected.seats)}</td></tr></tfoot>
      </table>
    </div>
  );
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
  const partyOptions = useMemo(() => (model?.parties || []).map((party) => party.party), [model]);
  const sensitivityConfig = useMemo(() => model?.regions
    ? normalizedSensitivity(state.sensitivity, state.sensitivity?.scope, model, partyOptions)
    : { scope: 'GB', party: 'Labour', nationalSwingPoints: 4, focusRegion: 'Scotland', focusMultiplier: 2 },
  [data, model, partyOptions, state.sensitivity]);
  const sensitivity = useMemo(() => {
    if (!model?.regions || !data?.declared?.results) return null;
    try { return runElectionLabSensitivity(data.declared.results, sensitivityConfig); } catch { return null; }
  }, [data, model, sensitivityConfig]);
  const replayDate = state.historicalReplay?.asOf || REPLAY_DEFAULT_AS_OF;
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
      && sameReplaySnapshot(replayPollSnapshot(poll), replayPin.poll)) || null
    : null;
  const replayPinError = replayPin && (
    replayPin.version !== HISTORICAL_POLL_REPLAY_VERSION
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
    if (!selectedReplayPoll || !data?.notional?.results || !data?.declared?.results) return null;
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
  }, [data, selectedReplayPoll]);
  const caseRows = useMemo(() => data?.declared?.results && data?.notional?.results ? hullCaseRows(data) : [], [data]);
  const [localJourneyStep, setLocalJourneyStep] = useState(0);
  const [sort, setSort] = useState({ key: 'flip', direction: 'desc' });
  const [showAllSensitivityRows, setShowAllSensitivityRows] = useState(false);
  const [workbenchOpen, setWorkbenchOpen] = useState(() => typeof window === 'undefined' || window.innerWidth > 600);
  const sensitivityPin = useMemo(() => sensitivity
    ? pinSensitivityRuns(sensitivity, data.manifest.releaseId, data.manifest.modelVersion)
    : null, [sensitivity, data]);

  useEffect(() => {
    if (!sensitivityPin || state.releaseId !== data?.manifest?.releaseId
      || state.modelVersion !== data?.manifest?.modelVersion
      || (state.sensitivity && state.sensitivity.modelVersion !== ELECTION_LAB_SENSITIVITY_VERSION)) return;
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

  if (status === 'loading' || status === 'idle') return <p className="lab-loading" role="status">Loading the frozen Election Lab data release.</p>;
  if (status === 'error') return <p className="lab-error" role="alert">The Election Lab data could not be loaded: {error?.message || 'network error'}.</p>;
  if (integrityError || model?.error) return <p className="lab-error" role="alert">Election Lab data check failed: {integrityError || model?.error}</p>;

  const { manifest } = data;
  const region = state.region === 'UK' || model.regions.some((item) => item.name === state.region) ? (state.region || 'UK') : 'UK';
  const selectedRegion = region === 'UK' ? null : model.regions.find((item) => item.name === region);
  const dataComparison = manifest.reconciliation;
  const hasSensitivityPin = Boolean(state.sensitivity);
  const pinIsCurrent = state.releaseId === manifest.releaseId
    && state.modelVersion === manifest.modelVersion
    && state.assumptionSetId === manifest.method.id
    && (!hasSensitivityPin || (state.sensitivity.releaseId === manifest.releaseId
      && state.sensitivity.baseModelVersion === manifest.modelVersion
      && state.sensitivity.modelVersion === ELECTION_LAB_SENSITIVITY_VERSION));
  const journey = state.journey === 'teach' || state.journey === 'story' ? state.journey : null;
  const steps = journey === 'story' ? STORY_STEPS : CLASS_STEPS;
  const stepIndex = journey ? Math.max(0, Math.min(steps.length - 1, Number.isInteger(state.journeyStep) ? state.journeyStep : localJourneyStep)) : 0;
  const step = steps[stepIndex];
  const changingSensitivityRows = sensitivity?.rows.filter((row) => row.aFlip || row.bFlip || row.a.winner !== row.b.winner) || [];
  const aFlipCount = sensitivity?.rows.filter((row) => row.aFlip).length || 0;
  const bFlipCount = sensitivity?.rows.filter((row) => row.bFlip).length || 0;
  const divergingSensitivityRows = sortSensitivity(
    sensitivity?.rows.filter((row) => row.a.winner !== row.b.winner) || [],
    'name',
    'asc',
  );
  const phoneSeatRows = (divergingSensitivityRows.length
    ? divergingSensitivityRows
    : sortSensitivity(sensitivity?.rows.filter((row) => row.aFlip || row.bFlip) || [], 'name', 'asc'))
    .slice(0, 3);
  const sensitivityRows = sortSensitivity(
    showAllSensitivityRows ? (sensitivity?.rows || []) : changingSensitivityRows,
    sort.key,
    sort.direction,
  );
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
  const applyPhoneExample = (focusRegion) => applySensitivity({
    scope: 'GB',
    party: 'Labour',
    nationalSwingPoints: 4,
    focusRegion,
    focusMultiplier: 2,
  });
  const adjustPhoneSwing = (deltaPoints) => applySensitivity({
    ...sensitivityConfig,
    nationalSwingPoints: Math.max(-20, Math.min(20, Math.round((sensitivityConfig.nationalSwingPoints + deltaPoints) * 2) / 2)),
  });
  const isPhoneExampleActive = (focusRegion) => sensitivityConfig.scope === 'GB'
    && sensitivityConfig.party === 'Labour'
    && sensitivityConfig.nationalSwingPoints === 4
    && sensitivityConfig.focusRegion === focusRegion
    && sensitivityConfig.focusMultiplier === 2;
  const changeSort = (key) => setSort((current) => ({
    key,
    direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc',
  }));
  const sortHeading = (key, label) => (
    <th scope="col" aria-sort={sort.key === key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="lab-sort-button" onClick={() => changeSort(key)}>{label}{sort.key === key ? (sort.direction === 'asc' ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );

  return (
    <section className="election-lab" aria-labelledby="election-lab-title">
      <h2 id="election-lab-title"><span className="lab-desktop-title">2024 FPTP and a regional list counterfactual</span><span className="lab-mobile-title">Change a swing. See the seats.</span></h2>
      <p className="lab-lede"><span className="lab-desktop-title">Explore how the published 2024 vote totals allocate under regional D&#8217;Hondt. Votes stay fixed inside each constituency; this is an illustrative counterfactual, not an election result.</span><span className="lab-mobile-title">Hypothetical scenarios from 2024 votes.</span></p>

      {!pinIsCurrent && (
        <div className="lab-error" role="alert">
          <p>This shared view is pinned to a different data release, model, or assumption set. The current v1 results are hidden to avoid silently changing the analysis.</p>
          <button type="button" className="lab-secondary-action" onClick={() => applyLabState({ sensitivity: sensitivityPin })}>Open the available v1 model</button>
        </div>
      )}

      {pinIsCurrent && <>
        <section className="lab-phone-studio" aria-labelledby="lab-phone-studio-title">
          <div className="lab-phone-studio-heading">
            <h3 id="lab-phone-studio-title">2024 swing</h3>
            <span className="lab-phone-scope">{sensitivity?.scope === 'NI' ? 'Northern Ireland · 18 seats' : 'Great Britain · 632 seats'}</span>
          </div>
          <p className="lab-note">Adjust the swing; both runs update live.</p>
          <details className="lab-phone-example-picker">
            <summary>Current setup: {sensitivityConfig.scope} / {sensitivityConfig.party} {sensitivityConfig.nationalSwingPoints > 0 ? '+' : ''}{sensitivityConfig.nationalSwingPoints.toFixed(1)} pp / {sensitivityConfig.focusRegion} {sensitivityConfig.focusMultiplier}x</summary>
          <div className="lab-phone-examples" role="group" aria-label="Ready-to-run swing examples">
            {PHONE_SWING_EXAMPLES.map((example) => (
              <button
                key={example.region}
                type="button"
                className="lab-phone-example"
                aria-pressed={isPhoneExampleActive(example.region)}
                aria-label={`Load ${example.label}: Labour plus 4 percentage points overall, with a two-times focus in ${example.region}`}
                onClick={() => applyPhoneExample(example.region)}
              >
                <strong>{example.label}</strong><span>Labour +4 pp · 2× focus</span>
              </button>
            ))}
          </div>
          </details>
          <div className="lab-phone-swing-control">
            <div className="lab-phone-swing-heading">
              <label htmlFor="lab-phone-swing">Run A national {sensitivityConfig.party} swing</label>
              <output htmlFor="lab-phone-swing">{sensitivityConfig.nationalSwingPoints > 0 ? '+' : ''}{sensitivityConfig.nationalSwingPoints.toFixed(1)} pp</output>
            </div>
            <input
              id="lab-phone-swing"
              type="range"
              min="-20"
              max="20"
              step="0.5"
              value={sensitivityConfig.nationalSwingPoints}
              aria-describedby="lab-phone-swing-help"
              onChange={(event) => applySensitivity({ ...sensitivityConfig, nationalSwingPoints: Number(event.target.value) })}
            />
          </div>
          <p id="lab-phone-swing-help" className="lab-phone-help">{sensitivity?.scope === 'NI' ? 'Northern Ireland only. Hypothetical scenario, not forecast.' : 'Great Britain excludes Northern Ireland. Hypothetical scenario, not forecast.'}</p>
          <a className="lab-primary-action lab-phone-cta" href="#lab-phone-results">See the seat changes</a>
          {sensitivity && <div className="lab-phone-results">
            <p className="lab-phone-outcome" id="lab-phone-results" role="status" aria-live="polite" aria-label="Current scenario result" tabIndex="-1">
              {sensitivity.scopeLabel}: at {sensitivity.nationalSwingPoints > 0 ? '+' : ''}{sensitivity.nationalSwingPoints.toFixed(1)} pp, Run A changes {aFlipCount} of {sensitivity.seatCount} seat winners; Run B changes {bFlipCount}. The runs choose different winners in {divergingSensitivityRows.length} seats.
            </p>
            {phoneSeatRows.length > 0 ? <>
              <h4>{divergingSensitivityRows.length > 0 ? 'First seats where A and B disagree' : 'First seats with a changed winner'}</h4>
              <ol className="lab-phone-seat-list" aria-label="First constituency changes from the selected scenario">
                {phoneSeatRows.map((row) => (
                  <li key={row.id} className="lab-phone-seat-card">
                    <strong>{row.name}</strong>
                    <div className="lab-phone-seat-outcomes">
                      <span><small>2024</small>{row.before.winner}</span>
                      <span><small>Run A</small>{row.a.winner}</span>
                      <span><small>Run B</small>{row.b.winner}</span>
                    </div>
                    <button type="button" className="lab-secondary-action" onClick={() => onAddToCompare(row.id)}>Compare this constituency</button>
                  </li>
                ))}
              </ol>
            </> : <p className="lab-note">No winner changes in this scenario. Increase the swing to explore; the full table below keeps every included seat available.</p>}
          </div>}
        </section>

        <details className="lab-progressive-workbench" open={workbenchOpen} onToggle={(event) => setWorkbenchOpen(event.currentTarget.open)}>
          <summary>
            <span className="lab-workbench-title">More Lab tools and controls</span>
            <span className="lab-workbench-items">Regional settings · detailed seat results · teaching · history · sources</span>
            <span className="lab-workbench-state">Current run: {sensitivityConfig.scope}, {sensitivityConfig.party} {sensitivityConfig.nationalSwingPoints > 0 ? '+' : ''}{sensitivityConfig.nationalSwingPoints.toFixed(1)} pp; {sensitivityConfig.focusRegion} at {sensitivityConfig.focusMultiplier}x</span>
          </summary>
          <div className="lab-workbench-content">
        <details className="lab-phone-precision">
          <summary>Adjust swing in 0.5-point steps</summary>
          <div className="lab-phone-stepper" aria-label="Fine tune national swing">
            <button type="button" aria-label={`Decrease ${sensitivityConfig.party} swing by 0.5 points`} disabled={sensitivityConfig.nationalSwingPoints <= -20} onClick={() => adjustPhoneSwing(-0.5)}>-0.5 pp</button>
            <button type="button" aria-label={`Increase ${sensitivityConfig.party} swing by 0.5 points`} disabled={sensitivityConfig.nationalSwingPoints >= 20} onClick={() => adjustPhoneSwing(0.5)}>+0.5 pp</button>
          </div>
        </details>
        <div className="lab-pathways" role="group" aria-label="Choose an Election Lab starting point">
          <button type="button" className="lab-path-card" aria-pressed={journey === 'teach'} onClick={() => {
            setLocalJourneyStep(0);
            applyLabState({ journey: 'teach', journeyStep: 0, region: 'Yorkshire and The Humber', sensitivity: sensitivityPin });
          }}>
            <strong>Teach a class</strong><span>Ready-to-run fixed-vote 2024 exercise</span>
          </button>
          <button type="button" className="lab-path-card" aria-pressed={journey === 'story'} onClick={() => {
            setLocalJourneyStep(0);
            applyLabState({ journey: 'story', journeyStep: 0, region: 'Yorkshire and The Humber', sensitivity: sensitivityPin });
          }}>
            <strong>Build a story</strong><span>Hull and East Yorkshire, 2019 notional to 2024</span>
          </button>
        </div>

        {journey && (
          <section className="lab-guide" aria-labelledby="lab-guide-title">
            <div className="lab-guide-heading">
              <h3 id="lab-guide-title">{journey === 'teach' ? 'Teach a class' : 'Build a story'}</h3>
              <span className="lab-step-count">{step.time || `Step ${stepIndex + 1} of ${steps.length}`}</span>
            </div>
            <h4>{step.title}</h4>
            <p>{step.task}</p>
            {step.handExample && <div className="lab-table-wrap lab-hand-inputs">
              <table className="lab-table">
                <caption>Hand calculation: allocate five seats across these three lists</caption>
                <thead><tr><th scope="col">List</th><th scope="col" className="num">Votes</th></tr></thead>
                <tbody><tr><th scope="row">Alpha</th><td className="num">1,000</td></tr><tr><th scope="row">Beta</th><td className="num">500</td></tr><tr><th scope="row">Gamma</th><td className="num">300</td></tr></tbody>
              </table>
            </div>}
            <div className="lab-guide-actions">
              <a className="lab-secondary-action" href={step.link}>{step.linkLabel}</a>
              <div>
                <button type="button" className="lab-secondary-action" disabled={stepIndex === 0} onClick={() => applyLabState({ journeyStep: stepIndex - 1 })}>Previous step</button>
                <button type="button" className="lab-primary-action" disabled={stepIndex === steps.length - 1} onClick={() => applyLabState({ journeyStep: stepIndex + 1 })}>Next step</button>
              </div>
            </div>
            <details className="lab-answer"><summary>{journey === 'teach' ? 'Lecturer note / answer' : 'Reporting note / answer'}</summary><p>{step.answer}</p>
              {step.handExample && <>
                <p>Winning quotient sequence: 1,000 (Alpha), then 500 (Alpha wins the exact tie), 500 (Beta), 333.33 (Alpha), and 300 (Gamma).</p>
                <div className="lab-table-wrap"><table className="lab-table"><caption>Five-seat worked allocation from the same D’Hondt allocator</caption><thead><tr><th scope="col">List</th><th scope="col" className="num">Seats</th></tr></thead><tbody>{HAND_EXAMPLE.map((list) => <tr key={list.id}><th scope="row">{list.label}</th><td className="num">{list.seats}</td></tr>)}</tbody></table></div>
              </>}
            </details>
          </section>
        )}

        {(journey === 'story' || (journey === 'teach' && step.id === 'hull')) && (
          <section className="lab-section" id="lab-hull-case" aria-labelledby="lab-hull-heading">
            <h3 id="lab-hull-heading">Hull and East Yorkshire: 2019 notional to 2024 declared</h3>
            <p className="lab-note">Six named seats inside Yorkshire and The Humber. The 2019 figures are published notional results on 2024 boundaries, not declared results; this subset is not a separate allocation region.</p>
            <div className="lab-table-wrap">
              <table className="lab-table lab-hull-table">
                <caption>Named constituencies and winner shares in the notional 2019 and declared 2024 snapshots</caption>
                <thead><tr><th scope="col">Constituency</th><th scope="col">2019 notional winner</th><th scope="col" className="num">2019 share</th><th scope="col">2024 declared winner</th><th scope="col" className="num">2024 share</th><th scope="col">Winner changed?</th><th scope="col">Story</th></tr></thead>
                <tbody>{caseRows.map(({ id, name, prior, current }) => (
                  <tr key={id}><th scope="row">{name}</th><td>{prior.partyGroup}</td><td className="num">{percent(prior.winnerShare)}</td><td>{current.partyGroup}</td><td className="num">{percent(current.winnerShare)}</td><td>{prior.partyGroup === current.partyGroup ? 'No' : 'Yes'}</td><td><button type="button" className="lab-secondary-action" onClick={() => onAddToCompare(id)}>Add {name} to Compare</button></td></tr>
                ))}</tbody>
              </table>
            </div>
            <p className="lab-note">Included constituencies: Kingston upon Hull East; Kingston upon Hull North and Cottingham; Kingston upon Hull West and Haltemprice; Beverley and Holderness; Bridlington and The Wolds; Goole and Pocklington.</p>
          </section>
        )}

        <section className="lab-section lab-sensitivity" id="lab-sensitivity" aria-labelledby="lab-sensitivity-heading">
          <div className="lab-sensitivity-heading">
            <div><p className="lab-eyebrow">Scenario workspace · not a forecast</p><h3 id="lab-sensitivity-heading">A/B regional-swing sensitivity</h3></div>
          </div>
          <p className="lab-note">Run A requests the same target-party percentage-point change wherever the declared slate allows it. Run B concentrates a larger change in one region, then calibrates the off-focus change to match Run A’s actual vote-weighted target-party share when possible.</p>
          <div className="lab-sensitivity-controls">
            <label>Scope
              <select value={sensitivityConfig.scope} onChange={(event) => {
                const nextScope = event.target.value;
                const nextRegion = nextScope === 'NI' ? 'Northern Ireland' : 'Scotland';
                applySensitivity({ ...sensitivityConfig, scope: nextScope, focusRegion: nextRegion });
              }}><option value="GB">Great Britain · 632 seats · excludes Northern Ireland</option><option value="NI">Northern Ireland · 18 seats only</option></select>
            </label>
            <label>Target party
              <select value={sensitivityConfig.party} onChange={(event) => applySensitivity({ ...sensitivityConfig, party: event.target.value })}>
                {partyOptions.map((party) => <option key={party} value={party}>{party}</option>)}
              </select>
            </label>
            <label>Run A national change (percentage points)
              <input type="number" min="-20" max="20" step="0.5" value={sensitivityConfig.nationalSwingPoints} onChange={(event) => applySensitivity({ ...sensitivityConfig, nationalSwingPoints: Number(event.target.value) })} />
            </label>
            <label>Run B focus region
              <select value={sensitivityConfig.focusRegion} onChange={(event) => applySensitivity({ ...sensitivityConfig, focusRegion: event.target.value })}>
                {model.regions.filter((item) => sensitivityConfig.scope === 'NI' ? item.name === 'Northern Ireland' : item.name !== 'Northern Ireland').map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select>
            </label>
            <label>Focus multiplier
              <select value={sensitivityConfig.focusMultiplier} onChange={(event) => applySensitivity({ ...sensitivityConfig, focusMultiplier: Number(event.target.value) })}>
                <option value="1.5">1.5×</option><option value="2">2×</option><option value="3">3×</option><option value="4">4×</option>
              </select>
            </label>
          </div>
          {sensitivity && <>
            <div className="lab-summary lab-sensitivity-summary" aria-label="Vote-weighted scenario comparison">
              <div><strong>{percent(sensitivity.baselineTargetShare)}</strong><span>baseline {sensitivity.party} share · {sensitivity.scope}</span></div>
              <div><strong>{percent(sensitivity.runATargetShare)}</strong><span>run A actual weighted share · {sensitivity.nationalSwingPoints > 0 ? '+' : ''}{sensitivity.nationalSwingPoints.toFixed(1)} pp</span></div>
              <div><strong>{percent(sensitivity.runBTargetShare)}</strong><span>run B actual weighted share · {sensitivity.focusRegion} focus</span></div>
              <div><strong>{(sensitivity.aggregateDifference * 100 >= 0 ? '+' : '')}{(sensitivity.aggregateDifference * 100).toFixed(3)} pp</strong><span>{sensitivity.aggregateMatches ? 'A/B target shares match within tolerance' : 'A/B target shares could not be matched'}</span></div>
            </div>
            <p className="lab-note" role="status">{sensitivity.scopeLabel}. Run B applies {sensitivity.focusSwingPoints.toFixed(1)} pp in {sensitivity.focusRegion}{sensitivity.outsideSwingPoints === null ? ' and has no off-focus region; A and B are identical in this NI-only scope.' : ` and ${sensitivity.outsideSwingPoints.toFixed(1)} pp across the other included regions.`} Shares are weighted by published 2024 valid votes; displayed swings, shares and margins are rounded for reading.</p>
            <div className="lab-sensitivity-toolbar">
              <p className="lab-note">Showing {showAllSensitivityRows ? sensitivityRows.length : changingSensitivityRows.length} of {sensitivity.seatCount} seats{showAllSensitivityRows ? '' : ' with a changed winner or a difference between runs'}.</p>
              <button type="button" className="lab-secondary-action" onClick={() => setShowAllSensitivityRows((value) => !value)}>{showAllSensitivityRows ? 'Show changed seats only' : 'Show every included seat'}</button>
            </div>
            {sensitivityRows.length > 0 ? <div className="lab-table-wrap">
              <table className="lab-table lab-sensitivity-table">
                <caption>Baseline and two modeled scenario winners with candidate-level winner margins in percentage points; sortable columns</caption>
                <thead><tr>{sortHeading('name', 'Constituency')}{sortHeading('region', 'Region')}{sortHeading('flip', 'Changed winner')}{sortHeading('before', 'Baseline margin (pp)')}{sortHeading('a', 'Run A margin (pp)')}{sortHeading('b', 'Run B margin (pp)')}{sortHeading('reason', 'Why the runs differ')}</tr></thead>
                <tbody>{sensitivityRows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">{row.name}<small>Baseline winner: {row.before.winner}</small></th>
                    <td>{row.region}</td>
                    <td><strong>A: {row.a.winner}</strong>{row.aFlip ? <small>Winner changed</small> : <small>Holds baseline</small>}<strong>B: {row.b.winner}</strong>{row.bFlip ? <small>Winner changed</small> : <small>Holds baseline</small>}</td>
                    <td className="num">{row.before.marginPoints.toFixed(1)}</td>
                    <td className="num">{row.a.marginPoints.toFixed(1)}</td>
                    <td className="num">{row.b.marginPoints.toFixed(1)}</td>
                    <td>{row.reason}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div> : <p className="lab-note">No winner changes under these assumptions. Use “Show every included seat” to inspect all baseline margins.</p>}
          </>}
          <details className="lab-method lab-sensitivity-method"><summary>Technical method and limitations</summary>
            <p><strong>Run A:</strong> the existing declared-slate uniform-party-share-shift method redistributes the target party’s share against all other declared candidates in each constituency. Missing target candidates do not receive votes; zero-share and 100% caps apply.</p>
            <p><strong>Run B:</strong> the same method applies the chosen multiplier in the focus region. Outside it, a single uniform swing is solved by bisection against Run A’s measured target-party aggregate, weighted by published valid votes. Calibration includes local candidate eligibility and share caps; a boundary case may not be matchable and is reported as such. A single-region scope has no off-focus seats, so A and B coincide.</p>
            <p>The candidate slate, turnout, boundaries and baseline votes are fixed. This is a sensitivity exercise, not a forecast; it does not model entrants, tactical voting, campaign effects, uncertainty, or actual vote-count rounding. Release {manifest.releaseId}; D’Hondt base model {manifest.modelVersion}; sensitivity model {ELECTION_LAB_SENSITIVITY_VERSION}; swing method {sensitivity?.methodVersion}.</p>
          </details>
        </section>

        <nav className="lab-quick-links" aria-label="Election Lab sections">
          <a href="#lab-seat-counterfactual">2024 seat counterfactual</a>
          <a href="#lab-region-detail">Regional allocations</a>
          <a href="#lab-2019-bridge">2019 to 2024 bridge</a>
          <a href="#lab-historical-replay">Historical poll replay</a>
          <a href="#lab-method">Method and sources</a>
        </nav>

        <section className="lab-section" id="lab-seat-counterfactual" aria-labelledby="lab-seat-heading">
          <h3 id="lab-seat-heading">2024 declared result and fixed-vote seats</h3>
          <div className="lab-summary" aria-label="Data release reconciliation">
            <div><strong>{integer(dataComparison.declared2024.seatCount)}</strong><span>declared 2024 seats</span></div>
            <div><strong>{integer(dataComparison.declared2024.validVotes)}</strong><span>declared valid votes</span></div>
            <div><strong>{integer(model.totalAllocatedSeats)}</strong><span>regional list seats allocated</span></div>
            <div><strong>{integer(model.regions.length)}</strong><span>regions, including Northern Ireland</span></div>
          </div>
          <div className="lab-table-wrap">
            <table className="lab-table lab-national-table">
              <caption>National party seat totals: declared 2024 first-past-the-post compared with the fixed-vote regional list counterfactual</caption>
              <thead><tr><th scope="col">Party</th><th scope="col" className="num">2024 vote share</th><th scope="col" className="num">FPTP seats</th><th scope="col" className="num">List seats</th><th scope="col" className="num">Seat change</th></tr></thead>
              <tbody>{model.parties.map((party) => (
                <tr key={party.party}>
                  <th scope="row">{party.party}{party.party === 'Independent' ? <small> {party.independentListCount} separate candidate lists</small> : null}</th>
                  <td className="num">{percent(party.voteShare)}</td>
                  <td className="num">{integer(party.fptpSeats)}</td>
                  <td className="num">{integer(party.dhondtSeats)}</td>
                  <td className="num">{delta(party.seatChange)}</td>
                </tr>
              ))}</tbody>
              <tfoot><tr><th scope="row">All seats</th><td className="num">100.0%</td><td className="num">{integer(model.totalSeats)}</td><td className="num">{integer(model.totalAllocatedSeats)}</td><td className="num">—</td></tr></tfoot>
            </table>
          </div>
          <p className="lab-note">The national table groups independent seats for comparison; the allocation keeps each named independent candidate as a separate one-candidate list.</p>
        </section>

        <section className="lab-section" id="lab-region-detail" aria-labelledby="lab-region-heading">
          <h3 id="lab-region-heading">Regional allocations</h3>
          <label className="lab-region-picker">Inspect region
            <select value={region} onChange={(event) => onStateChange({ ...state, region: event.target.value })}>
              <option value="UK">All 12 regions · 650 seats</option>
              {model.regions.map((item) => <option key={item.name} value={item.name}>{item.name} · {integer(item.seats)} seats</option>)}
            </select>
          </label>
          <p className="lab-note">Each region keeps its 2024 seat count. There is no threshold; a small-party vote is counted wherever the source records it.</p>
          <RegionalTable model={model} region={region} />
          {selectedRegion?.name === 'Northern Ireland' && <p className="lab-note">Northern Ireland is a separate 18-seat region in this counterfactual; its votes are not pooled with Great Britain.</p>}
        </section>

        <section className="lab-section" id="lab-2019-bridge" aria-labelledby="lab-bridge-heading">
          <h3 id="lab-bridge-heading">The same-boundary 2019 to 2024 bridge</h3>
          <p className="lab-note">2019 is the published notional result mapped onto the same 650 2024 constituencies. It is modelled party support, not declared 2019 constituency results.</p>
          <div className="lab-table-wrap">
            <table className="lab-table lab-bridge-table">
              <caption>Party votes and seats in the published 2019 notional snapshot and declared 2024 results on 2024 constituency boundaries</caption>
              <thead><tr><th scope="col">Party</th><th scope="col" className="num">2019 notional vote share</th><th scope="col" className="num">2019 notional seats</th><th scope="col" className="num">2024 vote share</th><th scope="col" className="num">2024 declared seats</th><th scope="col" className="num">Seat change</th></tr></thead>
              <tbody>{bridge.map((party) => (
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
        </section>

        <section className="lab-section lab-historical-replay" id="lab-historical-replay" aria-labelledby="lab-replay-heading">
          <p className="lab-eyebrow">Historical research exercise · not a forecast</p>
          <h3 id="lab-replay-heading">What was available by the cutoff?</h3>
          <p className="lab-note">This date-level GB replay maps a dated national voting-intention poll onto the published 2019 notional baseline on 2024 boundaries. The frozen declared 2024 result is held out and used only to score the runs. Northern Ireland's 18 seats are excluded from the poll input and error metrics; the supported comparison is Great Britain, 632 seats.</p>
          <div className="lab-sensitivity-controls lab-replay-controls">
            <label htmlFor="lab-replay-asof">Replay as-of date
              <input id="lab-replay-asof" type="date" min="2024-01-01" max="2024-07-04" value={replayDate} onChange={updateReplayDate} />
            </label>
            <p className="lab-note">A poll qualifies only when verified fieldwork end and source publication dates are both on or before this date.</p>
          </div>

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
            {replayCandidates.length > 0 ? <div className="lab-table-wrap">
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
              <p className="lab-note">Source publication date: {selectedReplayPoll.publishedDate}. Ipsos' page reports fieldwork from {selectedReplayPoll.fieldworkStart} to {selectedReplayPoll.fieldworkEnd}. The source page gives a date, not a publication time or historical timestamp. This replay therefore checks calendar dates only; it cannot establish availability before voting closed or before the 2024 result began to be reported.</p>
              <div className="lab-table-wrap">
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
            </>}

            {!selectedReplayPoll && replayCandidates.length > 0 && <p className="lab-note" role="status">
              {replayDate === '2024-07-03'
                ? 'No poll is eligible on 3 July: Ipsos completed fieldwork that day, but its source page is dated 4 July. Completed interviews are not treated as a public poll. No replay is run.'
                : `No source-verified GB poll matched the published-date and fieldwork cutoff for ${replayDate}. No replay is run and no missing value is treated as zero.`}
            </p>}

            {replayScores?.error && <p className="lab-error" role="alert">The replay could not be scored with the pinned baseline and target: {replayScores.error}.</p>}
            {selectedReplayPoll && replayScores && !replayScores.error && <>
              <div className="lab-table-wrap">
                <table className="lab-table lab-replay-scores">
                  <caption>GB model error against the separate held-out 2024 declared result; 632 matched constituencies</caption>
                  <thead><tr><th scope="col">Run</th><th scope="col" className="num">Local party vote-share MAE</th><th scope="col" className="num">Mean absolute party seat error</th><th scope="col" className="num">Total absolute party seat error</th></tr></thead>
                  <tbody>
                    <tr><th scope="row">Carry forward 2019 notional vote shares</th><td className="num">{percent(replayScores.baseline.metrics.meanAbsoluteLocalPartyShareError)} per party/seat</td><td className="num">{replayScores.baseline.metrics.meanAbsolutePartySeatError.toFixed(1)}</td><td className="num">{integer(replayScores.baseline.metrics.totalAbsolutePartySeatError)}</td></tr>
                    <tr><th scope="row">Ipsos mapped to baseline · uniform local percentage-point method</th><td className="num">{percent(replayScores.poll.metrics.meanAbsoluteLocalPartyShareError)} per party/seat</td><td className="num">{replayScores.poll.metrics.meanAbsolutePartySeatError.toFixed(1)}</td><td className="num">{integer(replayScores.poll.metrics.totalAbsolutePartySeatError)}</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="lab-table-wrap">
                <table className="lab-table lab-replay-seat-errors">
                  <caption>Held-out declared GB party seats and model seat differences</caption>
                  <thead><tr><th scope="col">Party</th><th scope="col" className="num">Baseline seats</th><th scope="col" className="num">Held-out seats</th><th scope="col" className="num">Baseline error</th><th scope="col" className="num">Poll mapped seats</th><th scope="col" className="num">Poll mapped error</th></tr></thead>
                  <tbody>{replayPartyRows.map(({ party, baseline, poll }) => (
                    <tr key={party}><th scope="row">{party}</th><td className="num">{integer(baseline?.projected || 0)}</td><td className="num">{integer(baseline?.actual ?? poll?.actual ?? 0)}</td><td className="num">{delta(baseline?.error || 0)}</td><td className="num">{integer(poll?.projected || 0)}</td><td className="num">{delta(poll?.error || 0)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              <p className="lab-note">Share error is mean absolute party-vote-share error within matched GB constituencies; seat errors compare party totals within the same 632-seat scope. Neither score is UK-wide. This single retrospective example is not a validation claim for other elections or dates.</p>
              <button type="button" className="lab-secondary-action" onClick={() => downloadHistoricalReplayCsv({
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
        </section>

        <details className="lab-method" id="lab-method">
          <summary>Method, caveats, release and sources</summary>
          <p><strong>Model:</strong> {manifest.method.name}. The nine English regions, Wales, Scotland and Northern Ireland each allocate their own 2024 seat count. Exact quotient ties use the documented alphabetical list-label rule, then a stable list ID; this deterministic teaching convention is not a statutory countback rule.</p>
          <ul>{ELECTION_LAB_ASSUMPTIONS.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
          <p><strong>2019 data:</strong> {dataComparison.notional2019.seatCount} published notional seat totals share the 2024 boundary set. Invalid-vote totals are available for {integer(dataComparison.notional2019.invalidVoteCoverageSeats)} of 650 notional seats; unavailable values remain unreported and are not treated as zero.</p>
          <p><strong>Release:</strong> {manifest.releaseId} · model {manifest.modelVersion} · v1 generated from source commit {manifest.sourceRepositoryCommit}.</p>
          <ul className="lab-sources">{manifest.sources.map((source) => (
            <li key={source.id}><a href={source.url} target="_blank" rel="noreferrer">{source.name}</a><span>{source.attribution} · {source.license}</span></li>
          ))}</ul>
          <p>Reuse notes: retain source links, license attribution, and the release ID with any extract; identify modifications. Check each source’s terms before reuse.</p>
        </details>
          </div>
        </details>
      </>}
    </section>
  );
}
