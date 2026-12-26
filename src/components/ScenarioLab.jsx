import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateBaselineShares, calculateScenarioSeatCounts, calculateScenarioShares, compareScenarioSeatCounts,
  isCompleteShareVector, NATIONAL_RAKE_SCENARIO_METHOD, PARTY_SCENARIO_METHOD,
  PARTY_SCENARIO_METHODS, SEAT_DONOR_TRANSFER_METHOD, applySeatDonorTransfer,
  applyCandidateWithdrawal, applyTurnoutShock, shareVectorTotal, simulatePartyShareScenario,
} from '../lib/multi-party-scenario';
import { num, pct, pp } from '../lib/analysis';
import { ELECTION_NIGHT_SHARE_FORMAT, CALL_HOLD_SHARE_FORMAT, CALL_HOLD_SHARE_MODEL } from '../lib/scenario-share';
import {
  calculateCallHoldRound, callHoldSeatOptions, describeRemainingVoteMargin, scoreCallHoldDecision,
} from '../lib/call-hold-game';

import { ActivityNav } from './Workspace';
import { ArrowRight, ArrowRightLeft, ChevronRight } from 'lucide-react';
import { ResearchSession } from '../lib/research-session';
import { matchesWords } from '../lib/explorer';
import { PartyDot } from './ExplorerFilters';
import { SharesEditor, SeatProjection, ShareInput } from './ScenarioShares';
import './ScenarioLab.css';

const SECTIONS = { shares: 'Party shares', seats: 'Seat changes', transfers: 'Transfers', runs: 'Saved runs', night: 'Election night' };
const COUNTRY_SCOPES = ['England', 'Scotland', 'Wales'];

function inScope(seat, geography) {
  if (geography === 'UK') return true;
  const isNI = seat?.country === 'Northern Ireland' || seat?.countryCode === 'NI';
  return geography === 'NI' ? isNI : !isNI;
}

function marginPoints(seat) {
  const candidates = seat?.simulatedCandidates || [];
  if (candidates.length < 2) return null;
  return Math.max(0, (candidates[0].share - candidates[1].share) * 100);
}

function moveSupport(vector, sourceParty, destinationParty, points) {
  const available = Math.max(0, Number(vector?.[sourceParty]) || 0);
  const moved = Math.min(points, available);
  return {
    ...vector,
    [sourceParty]: available - moved,
    [destinationParty]: (Number(vector?.[destinationParty]) || 0) + moved,
  };
}

function transferScenarioInputs(requestedShares, regionalShares, sourceParty, destinationParty, points) {
  const regional = Object.fromEntries(Object.entries(regionalShares || {}).map(([country, shares]) => [
    country, moveSupport(shares, sourceParty, destinationParty, points),
  ]));
  return { requestedShares: moveSupport(requestedShares, sourceParty, destinationParty, points), regionalShares: regional };
}

function seatCounts(seats, geography = 'GB') {
  return calculateScenarioSeatCounts(seats, { geography });
}

function electionNightSummary(seats) {
  const totals = calculateScenarioShares(seats, { geography: 'GB' });
  return {
    validVotes: totals.validVotes,
    votes: Object.fromEntries(Object.entries(totals.shares).map(([party, share]) => [party, share / 100 * totals.validVotes])),
    seats: calculateScenarioSeatCounts(seats, { geography: 'GB' }),
  };
}

function useStoredScenario(isPrivate) {
  const [stored, setStored] = useState(() => {
    if (isPrivate) return null;
    try { return JSON.parse(window.localStorage.getItem('gennytracks-scenario-saved') || 'null'); }
    catch { return null; }
  });
  const save = (value) => {
    if (isPrivate) return false;
    try {
      window.localStorage.setItem('gennytracks-scenario-saved', JSON.stringify(value));
      setStored(value);
      return true;
    } catch { return false; }
  };
  return [isPrivate ? null : stored, save];
}

function useStoredRuns(isPrivate) {
  const [runs, setRuns] = useState(() => {
    if (isPrivate) return [];
    try {
      const value = JSON.parse(window.localStorage.getItem('gennytracks-scenario-runs-v1') || '[]');
      return Array.isArray(value) ? value.slice(-8) : [];
    } catch { return []; }
  });
  const save = (value) => {
    if (isPrivate) return false;
    const next = (Array.isArray(value) ? value : []).slice(-8);
    try {
      window.localStorage.setItem('gennytracks-scenario-runs-v1', JSON.stringify(next));
      setRuns(next);
      return true;
    } catch { return false; }
  };
  return [isPrivate ? [] : runs, save];
}

function compactShareVector(values, baseline) {
  return Object.fromEntries(Object.entries(values || {}).filter(([party, value]) => (
    Number.isFinite(Number(value)) && Math.abs(Number(value) - Number(baseline?.[party] || 0)) > 1e-10
  )).map(([party, value]) => [party, Number(value)]));
}

function compactNamedRun(run, baselines, regionBaselines) {
  const geography = run.geography || 'GB';
  const compact = { ...run, shareEncoding: 'baseline-delta-v1' };
  const baselineShares = baselines?.[geography]?.shares;
  if (!baselineShares) return compact;
  compact.requestedShareOverrides = compactShareVector(run.requestedShares || baselineShares, baselineShares);
  const regionalOverrides = {};
  Object.entries(run.regionalShares || {}).forEach(([region, shares]) => {
    const regionalBase = regionBaselines?.[region]?.shares;
    regionalOverrides[region] = regionalBase ? compactShareVector(shares, regionalBase) : { ...shares };
  });
  compact.regionalShareOverrides = regionalOverrides;
  delete compact.requestedShares;
  delete compact.regionalShares;
  return compact;
}

function expandNamedRun(run, baseline, regionBaselines) {
  const requestedShares = run.requestedShares || (run.shareEncoding === 'baseline-delta-v1'
    ? { ...(baseline?.shares || {}), ...(run.requestedShareOverrides || {}) }
    : baseline?.shares || {});
  const regionalShares = run.regionalShares || (run.shareEncoding === 'baseline-delta-v1'
    ? Object.fromEntries(Object.entries(run.regionalShareOverrides || {}).map(([region, overrides]) => [
      region, { ...(regionBaselines?.[region]?.shares || {}), ...(overrides || {}) },
    ]))
    : {});
  return { ...run, requestedShares, regionalShares };
}

function seatMarginVotes(seat) {
  const candidates = seat?.simulatedCandidates || [];
  if (candidates.length < 2) return null;
  return Math.round(Math.max(0, candidates[0].share - candidates[1].share) * (Number(seat.validVotes) || 0));
}

function ElectionNightEffect({ title, beforeSeat, afterSeat, before, after, parties }) {
  if (!beforeSeat || !afterSeat || !before || !after) return null;
  const partySet = [...new Set([...(parties || []), ...Object.keys(before.votes || {}), ...Object.keys(after.votes || {})])]
    .sort((a, b) => a.localeCompare(b, 'en-GB'));
  const marginBefore = seatMarginVotes(beforeSeat);
  const marginAfter = seatMarginVotes(afterSeat);
  const flipped = beforeSeat.projectedParty !== afterSeat.projectedParty;
  const marginBeforeText = marginBefore === null ? 'no runner-up' : num(marginBefore) + ' votes';
  const marginAfterText = marginAfter === null ? 'no runner-up' : num(marginAfter) + ' votes';
  return <section className="election-night-effect" aria-label={title + ' results'}>
    <h4>{title}: {beforeSeat.name}</h4>
    <p>Winner: {beforeSeat.projectedParty} → {afterSeat.projectedParty}; {flipped ? 'seat flips' : 'no flip'}; modelled margin {marginBeforeText} → {marginAfterText}. Valid votes: {num(beforeSeat.validVotes)} → {num(afterSeat.validVotes)}.</p>
    <p className="note">Independent one-seat what-if compared with the pinned 2024 baseline. Vote totals are modelled and rounded to whole votes.</p>
    <div className="compare-table-wrap"><table className="compare-table"><caption>Great Britain totals before and after this separate card</caption><thead><tr><th scope="col">Party</th><th scope="col">Votes before</th><th scope="col">Votes after</th><th scope="col">Vote change</th><th scope="col">Seats before</th><th scope="col">Seats after</th></tr></thead><tbody>{partySet.map((party) => {
      const beforeVotes = Math.round(before.votes[party] || 0);
      const afterVotes = Math.round(after.votes[party] || 0);
      const voteChange = afterVotes - beforeVotes;
      return <tr key={party}><th scope="row">{party}</th><td className="num">{num(beforeVotes)}</td><td className="num">{num(afterVotes)}</td><td className="num">{voteChange > 0 ? '+' : ''}{num(voteChange)}</td><td className="num">{num(before.seats[party] || 0)}</td><td className="num">{num(after.seats[party] || 0)}</td></tr>;
    })}</tbody></table></div>
  </section>;
}

export default function ScenarioLab({
  election, seats, baseline, regionBaselines = {}, baselineByGeography = {}, scenario, scenarioSeats, onChange, onApply, applied,
  canApplyMap = true, onSelectSeat, scenarioError = '', dataReleaseId = '', dataReleaseHash = '',
  options = {}, update,
}) {
  const { privateMode } = useContext(ResearchSession);
  const [localSection, setSection] = useState(scenario.electionNight ? 'night' : 'shares');
  const section = Object.hasOwn(SECTIONS, options.scenarioView) ? options.scenarioView : localSection;
  const changeSection = (value) => {
    setSection(value);
    update?.({ scenarioView: value });
  };
  const savedNight = scenario.electionNight?.format === ELECTION_NIGHT_SHARE_FORMAT ? scenario.electionNight : null;
  const savedWithdrawal = savedNight?.cards?.withdrawal || {};
  const savedTurnout = savedNight?.cards?.turnout || {};
  const savedCallHold = savedNight?.callHold || null;
  const savedHeldStages = savedCallHold?.heldStages;
  const invalidCallHoldHistory = savedCallHold && savedHeldStages !== undefined && (
    !Array.isArray(savedHeldStages) || savedHeldStages.length > 2
    || new Set(savedHeldStages).size !== savedHeldStages.length
    || savedHeldStages.some((stage) => !Number.isInteger(stage)
      || stage < 1 || stage >= Number(savedCallHold.stage))
  );
  const nightReplayError = scenario.electionNight && !savedNight
    ? 'This Election Night replay uses an unsupported input format; open a link made by the current simulator.'
    : savedNight && (savedNight.releaseId !== dataReleaseId || savedNight.releaseHash !== dataReleaseHash)
      ? 'This Election Night replay is pinned to another results release. Its original inputs are not available here, so current results have not been substituted.'
      : savedNight && (savedNight.modelVersion !== 'matched-seat-transfer-v1' || savedNight.scope !== 'GB'
        || savedNight.hypothetical !== true || Number(savedNight.budgetPool) !== 500
        || !Number.isSafeInteger(Number(savedNight.budgetVotes)) || Number(savedNight.budgetVotes) < 1 || Number(savedNight.budgetVotes) > 500
        || !Number.isInteger(Number(savedNight.revealStage)) || Number(savedNight.revealStage) < 0 || Number(savedNight.revealStage) > 2
        || !Number.isInteger(Number(savedWithdrawal.transferPercent)) || Number(savedWithdrawal.transferPercent) < 0 || Number(savedWithdrawal.transferPercent) > 100
        || Number(savedWithdrawal.abstentionPercent) !== 100 - Number(savedWithdrawal.transferPercent)
        || !Number.isInteger(Number(savedTurnout.shareA)) || Number(savedTurnout.shareA) < 0 || Number(savedTurnout.shareA) > 100
        || Number(savedTurnout.shareB) !== 100 - Number(savedTurnout.shareA)
        || (savedTurnout.additionalVotes !== '' && (!Number.isSafeInteger(Number(savedTurnout.additionalVotes))
          || Number(savedTurnout.additionalVotes) < 1 || Number(savedTurnout.additionalVotes) > 5000))
        || (savedCallHold && (savedCallHold.format !== CALL_HOLD_SHARE_FORMAT
          || savedCallHold.modelVersion !== CALL_HOLD_SHARE_MODEL
          || savedCallHold.releaseId !== dataReleaseId || savedCallHold.releaseHash !== dataReleaseHash
          || savedCallHold.scope !== 'GB' || savedCallHold.hypothetical !== true
          || !Number.isSafeInteger(Number(savedCallHold.round)) || Number(savedCallHold.round) < 1
          || !String(savedCallHold.seatId || '').trim()
          || !Number.isInteger(Number(savedCallHold.stage)) || Number(savedCallHold.stage) < 1 || Number(savedCallHold.stage) > 3
          || ![null, 'call', 'hold'].includes(savedCallHold.decision)
          || invalidCallHoldHistory)))
        ? 'This Election Night replay uses unsupported model assumptions; current results have not been substituted.'
      : '';
  const [seatQuery, setSeatQuery] = useState('');
  const [region, setRegion] = useState('');
  const [seatFilter, setSeatFilter] = useState('close');
  const [limit, setLimit] = useState(40);
  const [regionalCountry, setRegionalCountry] = useState('England');
  const [sourceParty, setSourceParty] = useState('Labour');
  const [destinationParty, setDestinationParty] = useState('Conservative');
  const [transfer, setTransfer] = useState(4);
  const [scenarioRunName, setScenarioRunName] = useState(scenario.runName || '');
  const [selectedRunId, setSelectedRunId] = useState('');
  const [runAId, setRunAId] = useState(scenario.comparisonRuns?.[0]?.id || '');
  const [runBId, setRunBId] = useState(scenario.comparisonRuns?.[1]?.id || '');
  const [activeOverrideId, setActiveOverrideId] = useState('');
  const [inspectSeatId, setInspectSeatId] = useState(scenario.inspectSeatId || '');
  const [sweepFrom, setSweepFrom] = useState(0);
  const [sweepTo, setSweepTo] = useState(10);
  const [nightTargetParty, setNightTargetParty] = useState(savedNight?.targetParty || 'Labour');
  const [nightCounterParty, setNightCounterParty] = useState(savedNight?.counterParty || 'Conservative');
  const [nightGainSeatId, setNightGainSeatId] = useState(savedNight?.gainSeatId || '');
  const [nightOffsetSeatId, setNightOffsetSeatId] = useState(savedNight?.offsetSeatId || '');
  const [nightBudgetVotes, setNightBudgetVotes] = useState(savedNight?.budgetVotes ?? 500);
  const [nightStage, setNightStage] = useState(Math.min(2, Math.max(0, Number(savedNight?.revealStage) || 0)));
  const [withdrawalEnabled, setWithdrawalEnabled] = useState(Boolean(savedWithdrawal.enabled));
  const [withdrawalSeatId, setWithdrawalSeatId] = useState(savedWithdrawal.seatId || '');
  const [withdrawnCandidateId, setWithdrawnCandidateId] = useState(savedWithdrawal.candidateId || '');
  const [withdrawalRecipient, setWithdrawalRecipient] = useState(savedWithdrawal.recipientParty || '');
  const [withdrawalTransferPercent, setWithdrawalTransferPercent] = useState(savedWithdrawal.transferPercent ?? 40);
  const [turnoutEnabled, setTurnoutEnabled] = useState(Boolean(savedTurnout.enabled));
  const [turnoutSeatId, setTurnoutSeatId] = useState(savedTurnout.seatId || '');
  const [turnoutPartyA, setTurnoutPartyA] = useState(savedTurnout.partyA || '');
  const [turnoutPartyB, setTurnoutPartyB] = useState(savedTurnout.partyB || '');
  const [turnoutVotes, setTurnoutVotes] = useState(savedTurnout.additionalVotes ?? 500);
  const [turnoutShareA, setTurnoutShareA] = useState(savedTurnout.shareA ?? 50);
  const [callHoldSeatId, setCallHoldSeatId] = useState(savedCallHold?.seatId || '');
  const [callHoldRound, setCallHoldRound] = useState(savedCallHold?.round ?? 1);
  const [callHoldStage, setCallHoldStage] = useState(savedCallHold?.stage ?? 1);
  const [callHoldDecision, setCallHoldDecision] = useState(savedCallHold?.decision ?? null);
  const [callHoldHeldStages, setCallHoldHeldStages] = useState(Array.isArray(savedHeldStages) ? savedHeldStages.map(Number) : []);
  const [callHoldTouched, setCallHoldTouched] = useState(Boolean(savedCallHold));
  const [callHoldUserEdited, setCallHoldUserEdited] = useState(false);
  const [nightTouched, setNightTouched] = useState(Boolean(scenario.electionNight));
  const [nightEdited, setNightEdited] = useState(false);
  const [runSaveStatus, setRunSaveStatus] = useState('');
  const [runLoadMessage, setRunLoadMessage] = useState('');
  const [savedScenario, saveScenario] = useStoredScenario(privateMode);
  const [namedRuns, saveNamedRuns] = useStoredRuns(privateMode);
  const markCallHoldEdited = () => {
    if (!callHoldSeatId && callHoldSeat?.id) setCallHoldSeatId(callHoldSeat.id);
    setCallHoldTouched(true);
    setCallHoldUserEdited(true);
    setNightTouched(true);
  };
  const method = scenario.method || PARTY_SCENARIO_METHOD;
  const methodInfo = PARTY_SCENARIO_METHODS.find((item) => item.id === method) || PARTY_SCENARIO_METHODS[0];
  const geography = scenario.geography || 'GB';
  const geographyLabel = geography === 'NI' ? 'Northern Ireland' : geography === 'UK' ? 'United Kingdom' : 'Great Britain';
  const baselineShares = baseline?.shares || {};
  const parties = useMemo(() => Object.keys(baselineShares).sort((a, b) => (
    (baselineShares[b] || 0) - (baselineShares[a] || 0) || a.localeCompare(b, 'en-GB')
  )), [baselineShares]);
  useEffect(() => {
    const nextSource = parties.includes(sourceParty) ? sourceParty : (parties[0] || '');
    const nextDestination = parties.includes(destinationParty) && destinationParty !== nextSource
      ? destinationParty : (parties.find((party) => party !== nextSource) || '');
    if (nextSource !== sourceParty) setSourceParty(nextSource);
    if (nextDestination !== destinationParty) setDestinationParty(nextDestination);
  }, [parties, sourceParty, destinationParty]);
  const requestedShares = scenario.requestedShares || baselineShares;
  const shareTotal = shareVectorTotal(requestedShares);
  const shareVectorComplete = isCompleteShareVector(requestedShares, parties);
  const regionalBaseRaw = regionBaselines?.[regionalCountry]?.shares || {};
  const regionalBaseShares = Object.fromEntries(parties.map((party) => [party, Number(regionalBaseRaw[party]) || 0]));
  const regionalRequestedShares = scenario.regionalShares?.[regionalCountry] || regionalBaseShares;
  const regionalEnabled = Boolean(scenario.regionalShares?.[regionalCountry]);
  const regionalComplete = Object.entries(scenario.regionalShares || {}).every(([country, shares]) => COUNTRY_SCOPES.includes(country) && isCompleteShareVector(shares, parties));
  const complete = shareVectorComplete && regionalComplete;
  const scopedSeats = useMemo(() => (seats || []).filter((seat) => inScope(seat, geography)), [seats, geography]);
  const counts = useMemo(() => compareScenarioSeatCounts(scenarioSeats || [], { geography }), [scenarioSeats, geography]);
  const changedSeats = (scenarioSeats || []).filter((seat) => inScope(seat, geography) && seat.scenarioWinnerChanged).length;
  const achieved = useMemo(() => calculateScenarioShares(scenarioSeats || [], { geography }), [scenarioSeats, geography]);
  const regions = useMemo(() => [...new Set(scopedSeats.map((seat) => seat.region).filter(Boolean))].sort(), [scopedSeats]);
  const baselineById = useMemo(() => new Map((seats || []).map((seat) => [seat.id, seat])), [seats]);
  const displayedSeats = useMemo(() => (scenarioSeats || []).filter((seat) => {
    if (!inScope(seat, geography)) return false;
    const gap = marginPoints(seat);
    if (seatFilter === 'close' && (gap === null || gap > 5)) return false;
    if (seatFilter === 'changes' && !seat.scenarioWinnerChanged) return false;
    if (region && seat.region !== region) return false;
    if (seatQuery && ![seat.id, seat.name, seat.region, seat.partyGroup, seat.scenarioBaselineParty, seat.projectedParty, seat.member,
      ...seat.simulatedCandidates?.map((c) => c.name) || []].some((value) => matchesWords(value, seatQuery))) return false;
    return true;
  }).sort((a, b) => (marginPoints(a) ?? Infinity) - (marginPoints(b) ?? Infinity) || a.name.localeCompare(b.name)), [scenarioSeats, geography, seatFilter, region, seatQuery]);
  const maxTransfer = Math.min(10, Math.max(0, Number(requestedShares[sourceParty]) || 0));
  const transferPoints = useMemo(() => Array.from({ length: 6 }, (_, index) => maxTransfer * index / 5), [maxTransfer]);
  const previewTransfer = complete && section === 'transfers' && sourceParty !== destinationParty && maxTransfer > 0;
  const sensitivity = useMemo(() => !previewTransfer ? [] : transferPoints.map((points) => {
    const inputs = transferScenarioInputs(requestedShares, scenario.regionalShares, sourceParty, destinationParty, points);
    try {
      const projection = simulatePartyShareScenario(seats, { ...inputs, baselineShares: baseline, geography, regionalBaselineShares: regionBaselines, seatOverrides: scenario.seatOverrides, method });
      const projectedCount = seatCounts(projection, geography)[destinationParty] || 0;
      return { points, seats: projectedCount, flips: projection.filter((seat) => inScope(seat, geography) && seat.scenarioWinnerChanged).length };
    } catch (error) { return { points, seats: null, flips: null, error: error.message }; }
  }), [transferPoints, requestedShares, sourceParty, destinationParty, seats, baseline, geography, scenario.regionalShares, regionBaselines, method, previewTransfer, scenario.seatOverrides]);
  const transferAtCurrent = useMemo(() => {
    if (!previewTransfer) return {};
    const points = Math.min(transfer, maxTransfer);
    const inputs = transferScenarioInputs(requestedShares, scenario.regionalShares, sourceParty, destinationParty, points);
    try {
      const projection = simulatePartyShareScenario(seats, { ...inputs, baselineShares: baseline, geography, regionalBaselineShares: regionBaselines, seatOverrides: scenario.seatOverrides, method });
      return { inputs: inputs.requestedShares, seats: seatCounts(projection, geography)[destinationParty] || 0, flips: projection.filter((seat) => inScope(seat, geography) && seat.scenarioWinnerChanged).length };
    } catch (error) { return { inputs: inputs.requestedShares, seats: null, flips: null, error: error.message }; }
  }, [requestedShares, sourceParty, destinationParty, transfer, maxTransfer, seats, baseline, geography, scenario.regionalShares, regionBaselines, method, previewTransfer, scenario.seatOverrides]);
  const savedPinned = Boolean(savedScenario?.dataReleaseId && savedScenario?.dataReleaseHash);
  const savedReleaseMatches = savedPinned && savedScenario.dataReleaseId === dataReleaseId && savedScenario.dataReleaseHash === dataReleaseHash;
  const savedCompatible = savedScenario?.geography === geography && savedReleaseMatches;
  const savedBaseline = baselineByGeography?.[geography] || baseline;
  const savedProjection = useMemo(() => savedCompatible && savedScenario?.requestedShares
    ? (() => {
      try {
        return simulatePartyShareScenario(seats, { requestedShares: savedScenario.requestedShares, baselineShares: savedBaseline, geography, regionalShares: savedScenario.regionalShares || {}, seatOverrides: savedScenario.seatOverrides || {}, regionalBaselineShares: regionBaselines, method: savedScenario.method || PARTY_SCENARIO_METHOD });
      } catch { return null; }
    })()
    : null, [savedCompatible, savedScenario, seats, savedBaseline, geography, regionBaselines]);
  const savedChanges = useMemo(() => savedProjection?.filter((seat) => (
    seat.projectedParty !== (baselineById.get(seat.id)?.partyGroup)
  )).length || 0, [savedProjection, baselineById, geography]);
  const savedCount = savedProjection ? seatCounts(savedProjection, geography) : null;
  const savedComparisonRows = savedCount ? [...new Set([...counts.map((row) => row.party), ...Object.keys(savedCount)])]
    .sort((a, b) => a.localeCompare(b, 'en-GB'))
    .map((party) => ({ party, current: counts.find((row) => row.party === party)?.projected || 0, saved: savedCount[party] || 0 }))
    : null;
  const linkedRuns = scenario.comparisonRuns;
  const availableRuns = useMemo(() => [...new Map([...namedRuns, ...(Array.isArray(linkedRuns) ? linkedRuns.slice(-2) : [])].map((run) => [run.id, run])).values()], [namedRuns, linkedRuns]);
  const runResults = useMemo(() => section !== 'runs' ? [] : availableRuns.map((run) => {
    if (!run.dataReleaseId || !run.dataReleaseHash) return { run, error: 'This run lacks a verified data-release ID and hash, so it cannot be replayed against the current results.' };
    if (!dataReleaseId || !dataReleaseHash) return { run, error: 'The active verified data release ID or hash is not loaded, so this run cannot be compared yet.' };
    const releaseMismatch = Boolean((run.dataReleaseId && dataReleaseId && run.dataReleaseId !== dataReleaseId)
      || (run.dataReleaseHash && dataReleaseHash && run.dataReleaseHash !== dataReleaseHash));
    if (releaseMismatch) return { run, error: 'This run is pinned to a different data release. Load that release before comparing it.' };
    const runGeography = run.geography || 'GB';
    const runBaseline = baselineByGeography?.[runGeography] || baseline;
    const expandedRun = expandNamedRun(run, runBaseline, regionBaselines);
    try {
      const runSeats = simulatePartyShareScenario(seats, {
        requestedShares: expandedRun.requestedShares,
        baselineShares: runBaseline,
        geography: runGeography,
        regionalShares: expandedRun.regionalShares || {},
        regionalBaselineShares: regionBaselines,
        seatOverrides: expandedRun.seatOverrides || {},
        method: expandedRun.method || PARTY_SCENARIO_METHOD,
      });
      return { run: expandedRun, seats: runSeats, byId: new Map(runSeats.map((seat) => [seat.id, seat])), counts: calculateScenarioSeatCounts(runSeats, { geography: runGeography }) };
    } catch (error) { return { run: expandedRun, error: error.message || 'This run cannot be allocated.' }; }
  }), [section, availableRuns, seats, baseline, baselineByGeography, regionBaselines, dataReleaseId, dataReleaseHash]);
  const runA = runResults.find((result) => result.run.id === runAId);
  const runB = runResults.find((result) => result.run.id === runBId);
  const runsComparable = Boolean(runA && runB && runA.seats && runB.seats
    && runA.run.dataReleaseId && runA.run.dataReleaseHash
    && runA.run.dataReleaseId === dataReleaseId && runA.run.dataReleaseHash === dataReleaseHash
    && runA.run.geography === runB.run.geography
    && runA.run.dataReleaseId === runB.run.dataReleaseId
    && runA.run.dataReleaseHash === runB.run.dataReleaseHash);
  const runComparisonRows = runsComparable ? [...new Set([...Object.keys(runA.counts), ...Object.keys(runB.counts)])]
    .sort((a, b) => a.localeCompare(b, 'en-GB'))
    .map((party) => ({ party, a: runA.counts[party] || 0, b: runB.counts[party] || 0 })) : [];
  useEffect(() => {
    if (!runA?.run || !runB?.run) return;
    const next = [runA.run, runB.run].map((run) => compactNamedRun(run, baselineByGeography, regionBaselines));
    if (JSON.stringify(scenario.comparisonRuns || []) !== JSON.stringify(next)) {
      onChange({ ...scenario, comparisonRuns: next });
    }
  }, [runA, runB, scenario.comparisonRuns, scenario, onChange, baselineByGeography, regionBaselines]);
  useEffect(() => {
    if (inspectSeatId && scenario.inspectSeatId !== inspectSeatId) onChange({ ...scenario, inspectSeatId });
  }, [inspectSeatId, scenario.inspectSeatId, scenario, onChange]);
  const runComparisonSeats = runsComparable ? (seats || []).filter((seat) => inScope(seat, runA.run.geography)) : scopedSeats;
  const localOverrides = scenario.seatOverrides || {};
  const localOverrideSeatId = localOverrides[activeOverrideId] ? activeOverrideId : (Object.keys(localOverrides)[0] || '');
  const localOverride = localOverrides[localOverrideSeatId] || null;
  const localOverrideSeat = baselineById.get(localOverrideSeatId) || null;
  const currentOverrideSeat = (scenarioSeats || []).find((seat) => seat.id === localOverrideSeatId) || null;
  const localParties = [...new Set((currentOverrideSeat?.simulatedCandidates || localOverrideSeat?.candidates || [])
    .map((row) => row.party || row.partyGroup).filter(Boolean))];
  const localSourceParty = localOverride?.sourceParty || localParties[0] || '';
  const localDestinationParty = localOverride?.destinationParty || localParties.find((party) => party !== localSourceParty) || '';
  const scenarioSeatsWithoutLocalOverride = useMemo(() => {
    if (!localOverrideSeatId) return [];
    try {
      return simulatePartyShareScenario(seats, {
        requestedShares, baselineShares: baseline, geography,
        regionalShares: scenario.regionalShares || {}, regionalBaselineShares: regionBaselines,
        method, seatOverrides: {},
      });
    } catch { return []; }
  }, [localOverrideSeatId, seats, requestedShares, baseline, geography, scenario.regionalShares, regionBaselines, method]);
  const localOverrideBaseSeat = scenarioSeatsWithoutLocalOverride.find((seat) => seat.id === localOverrideSeatId) || null;
  const localSourceCurrentShare = (localOverrideBaseSeat?.simulatedCandidates || [])
    .filter((row) => row.party === localSourceParty).reduce((sum, row) => sum + Number(row.share || 0), 0) * 100;
  const localSourceAvailable = Math.max(0, localSourceCurrentShare);
  const sweepMax = Math.min(100, localSourceAvailable);
  const sweepStart = Math.max(0, Number(sweepFrom) || 0);
  const sweepEnd = Math.max(0, Math.min(sweepMax, Number(sweepTo) || 0));
  const localSweep = useMemo(() => {
    if (!localOverrideSeatId || !localOverride || !localOverrideBaseSeat || sweepEnd < sweepStart) return { rows: [], changes: [], error: '' };
    const steps = Math.round((sweepEnd - sweepStart) * 10);
    if (steps > 2000) return { rows: [], changes: [], error: 'Choose an interval no wider than 200 points at 0.1-point steps.' };
    const rows = [];
    try {
      for (let index = 0; index <= steps; index += 1) {
        const points = Math.round((sweepStart + index / 10) * 10) / 10;
        const candidates = applySeatDonorTransfer(localOverrideBaseSeat.simulatedCandidates, {
          sourceParty: localOverride.sourceParty,
          destinationParty: localOverride.destinationParty,
          points,
          validVotes: localOverrideBaseSeat.validVotes,
        });
        rows.push({ points, winner: candidates[0]?.party || '', marginVotes: Math.round(Math.max(0, (candidates[0]?.share || 0) - (candidates[1]?.share || 0)) * (Number(localOverrideBaseSeat.validVotes) || 0)), tied: Boolean(candidates[1] && Math.abs(candidates[0].share - candidates[1].share) < 1e-10) });
      }
      const changes = rows.slice(1).filter((row, index) => row.winner !== rows[index].winner)
        .map((row, index) => ({ ...row, from: rows[rows.indexOf(row) - 1]?.winner || '' }));
      return { rows, changes, error: '' };
    } catch (error) { return { rows: [], changes: [], error: error.message || 'This interval is infeasible.' }; }
  }, [localOverrideSeatId, localOverride, localOverrideBaseSeat, sweepStart, sweepEnd]);
  const electionNightBaseline = baselineByGeography?.GB || calculateBaselineShares(seats, { geography: 'GB' });
  const electionNightBaseSeats = useMemo(() => {
    try {
      return simulatePartyShareScenario(seats, {
        requestedShares: electionNightBaseline.shares,
        baselineShares: electionNightBaseline,
        geography: 'GB',
        method: PARTY_SCENARIO_METHOD,
      });
    } catch { return []; }
  }, [seats, electionNightBaseline]);
  const nightParties = useMemo(() => Object.keys(electionNightBaseline.shares || {}).sort((a, b) => a.localeCompare(b, 'en-GB')), [electionNightBaseline]);
  useEffect(() => {
    const nextTarget = nightParties.includes(nightTargetParty) ? nightTargetParty : (nightParties.includes('Labour') ? 'Labour' : nightParties[0] || '');
    const nextCounter = nightParties.includes(nightCounterParty) && nightCounterParty !== nextTarget
      ? nightCounterParty : (nightParties.find((party) => party !== nextTarget) || '');
    if (nextTarget !== nightTargetParty) setNightTargetParty(nextTarget);
    if (nextCounter !== nightCounterParty) setNightCounterParty(nextCounter);
  }, [nightParties, nightTargetParty, nightCounterParty]);
  const nightBudgetPool = 500;
  const nightSeatCandidates = electionNightBaseSeats.filter((seat) => inScope(seat, 'GB') && seat.simulatedCandidates?.length > 1);
  const nightIncomingOptions = nightSeatCandidates.filter((seat) => (
    seat.simulatedCandidates[0]?.party === nightCounterParty
    && seat.simulatedCandidates[1]?.party === nightTargetParty
    && Number(seat.majority) < nightBudgetPool * 2
  )).sort((a, b) => Number(a.majority) - Number(b.majority) || a.name.localeCompare(b.name, 'en-GB'));
  const nightOffsetOptions = nightSeatCandidates.filter((seat) => (
    seat.simulatedCandidates[0]?.party === nightTargetParty
    && seat.simulatedCandidates[1]?.party === nightCounterParty
    && Number(seat.majority) > nightBudgetPool * 2
  )).sort((a, b) => Number(b.majority) - Number(a.majority) || a.name.localeCompare(b.name, 'en-GB'));
  const nightGainSeat = nightIncomingOptions.find((seat) => seat.id === nightGainSeatId) || nightIncomingOptions[0] || null;
  const nightOffsetSeat = nightOffsetOptions.find((seat) => seat.id === nightOffsetSeatId) || nightOffsetOptions[0] || null;
  const nightCardSeatOptions = nightSeatCandidates.filter((seat) => (
    new Set((seat.simulatedCandidates || []).map((row) => row.party)).size >= 2
  )).sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
  const callHoldSeats = useMemo(() => callHoldSeatOptions(seats), [seats]);
  const callHoldSeat = callHoldSeats.find((seat) => seat.id === callHoldSeatId)
    || (!savedCallHold ? callHoldSeats[0] : null) || null;
  useEffect(() => {
    if (!callHoldSeatId && !savedCallHold && callHoldSeats.length) setCallHoldSeatId(callHoldSeats[0].id);
  }, [callHoldSeatId, savedCallHold, callHoldSeats]);
  const withdrawalSeat = nightCardSeatOptions.find((seat) => seat.id === withdrawalSeatId) || nightCardSeatOptions[0] || null;
  const withdrawalCandidates = withdrawalSeat?.simulatedCandidates || [];
  const activeWithdrawnCandidate = withdrawalCandidates.find((row) => row.id === withdrawnCandidateId)
    || withdrawalCandidates[withdrawalCandidates.length - 1] || null;
  const activeWithdrawnParty = activeWithdrawnCandidate?.party || '';
  const withdrawalRecipientOptions = [...new Set(withdrawalCandidates.map((row) => row.party))].filter((party) => party !== activeWithdrawnParty);
  const activeWithdrawalRecipient = withdrawalRecipientOptions.includes(withdrawalRecipient)
    ? withdrawalRecipient : (withdrawalSeat?.simulatedCandidates?.find((row) => row.party !== activeWithdrawnParty)?.party || '');
  const turnoutSeat = nightCardSeatOptions.find((seat) => seat.id === turnoutSeatId) || nightCardSeatOptions[0] || null;
  const turnoutParties = [...new Set((turnoutSeat?.simulatedCandidates || []).map((row) => row.party))];
  const activeTurnoutPartyA = turnoutParties.includes(turnoutPartyA) ? turnoutPartyA : turnoutSeat?.simulatedCandidates?.[0]?.party || '';
  const activeTurnoutPartyB = turnoutParties.includes(turnoutPartyB) && turnoutPartyB !== activeTurnoutPartyA
    ? turnoutPartyB : (turnoutSeat?.simulatedCandidates?.find((row) => row.party !== activeTurnoutPartyA)?.party || '');
  const nightShareState = useMemo(() => ({
    format: ELECTION_NIGHT_SHARE_FORMAT,
    modelVersion: 'matched-seat-transfer-v1',
    releaseId: dataReleaseId,
    releaseHash: dataReleaseHash,
    scope: 'GB',
    hypothetical: true,
    targetParty: nightTargetParty,
    counterParty: nightCounterParty,
    gainSeatId: nightGainSeat?.id || nightGainSeatId,
    offsetSeatId: nightOffsetSeat?.id || nightOffsetSeatId,
    budgetVotes: Number(nightBudgetVotes),
    budgetPool: nightBudgetPool,
    revealStage: nightStage,
    cards: {
      withdrawal: {
        enabled: withdrawalEnabled,
        seatId: withdrawalSeat?.id || withdrawalSeatId,
        candidateId: activeWithdrawnCandidate?.id || withdrawnCandidateId,
        recipientParty: activeWithdrawalRecipient || withdrawalRecipient,
        transferPercent: Number(withdrawalTransferPercent),
        abstentionPercent: 100 - Number(withdrawalTransferPercent),
      },
      turnout: {
        enabled: turnoutEnabled,
        seatId: turnoutSeat?.id || turnoutSeatId,
        additionalVotes: typeof turnoutVotes === 'string' ? turnoutVotes : Number(turnoutVotes),
        partyA: activeTurnoutPartyA || turnoutPartyA,
        partyB: activeTurnoutPartyB || turnoutPartyB,
        shareA: Number(turnoutShareA),
        shareB: 100 - Number(turnoutShareA),
      },
    },
    ...(callHoldTouched || savedCallHold ? { callHold: {
      format: CALL_HOLD_SHARE_FORMAT,
      modelVersion: CALL_HOLD_SHARE_MODEL,
      releaseId: dataReleaseId,
      releaseHash: dataReleaseHash,
      scope: 'GB',
      hypothetical: true,
      seatId: callHoldSeat?.id || callHoldSeatId,
      round: Number(callHoldRound),
      stage: Number(callHoldStage),
      decision: callHoldDecision,
      ...(callHoldHeldStages.length ? { heldStages: callHoldHeldStages } : {}),
    } } : {}),
  }), [dataReleaseId, dataReleaseHash, nightTargetParty, nightCounterParty, nightGainSeat, nightGainSeatId, nightOffsetSeat, nightOffsetSeatId, nightBudgetVotes, nightBudgetPool, nightStage, withdrawalEnabled, withdrawalSeat, withdrawalSeatId, activeWithdrawnCandidate, withdrawnCandidateId, activeWithdrawalRecipient, withdrawalRecipient, withdrawalTransferPercent, turnoutEnabled, turnoutSeat, turnoutSeatId, activeTurnoutPartyA, turnoutPartyA, activeTurnoutPartyB, turnoutPartyB, turnoutVotes, turnoutShareA, callHoldTouched, savedCallHold, callHoldSeat, callHoldSeatId, callHoldRound, callHoldStage, callHoldDecision, callHoldHeldStages]);
  const otherNightInputInvalid = savedNight && !nightEdited && (
    !nightIncomingOptions.some((seat) => seat.id === savedNight.gainSeatId)
    || !nightOffsetOptions.some((seat) => seat.id === savedNight.offsetSeatId)
    || (savedWithdrawal.enabled && (!nightCardSeatOptions.some((seat) => seat.id === savedWithdrawal.seatId)
      || !withdrawalCandidates.some((row) => row.id === savedWithdrawal.candidateId)
      || !withdrawalRecipientOptions.includes(savedWithdrawal.recipientParty)))
    || (savedTurnout.enabled && (!nightCardSeatOptions.some((seat) => seat.id === savedTurnout.seatId)
      || !turnoutParties.includes(savedTurnout.partyA) || !turnoutParties.includes(savedTurnout.partyB)
      || savedTurnout.partyA === savedTurnout.partyB))
  );
  const callHoldSeatInvalid = savedCallHold && !callHoldUserEdited
    && !callHoldSeats.some((seat) => seat.id === savedCallHold.seatId);
  const nightReplayInputError = nightReplayError
    || (otherNightInputInvalid ? 'A saved Election Night choice is no longer eligible in its pinned results. The linked calls were not replaced with a different seat or candidate.' : '')
    || (callHoldSeatInvalid ? 'The saved Call or Hold constituency is not in this pinned Great Britain release. Choose another seat to start a new round; no substitute was loaded.' : '');
  const callHoldResult = useMemo(() => {
    if (nightReplayInputError) return { error: nightReplayInputError };
    if (!callHoldSeat) return { error: 'No eligible Great Britain result is available for a synthetic count.' };
    return calculateCallHoldRound({
      seat: callHoldSeat, releaseId: dataReleaseId, releaseHash: dataReleaseHash,
      round: callHoldRound, stage: callHoldStage,
    });
  }, [nightReplayInputError, callHoldSeat, dataReleaseId, dataReleaseHash, callHoldRound, callHoldStage]);
  const callHoldScore = callHoldDecision && callHoldResult.result
    ? scoreCallHoldDecision(callHoldDecision, callHoldDecision === 'call' ? callHoldResult.result.leader.id : '', callHoldResult.declaredWinner.id, callHoldStage)
    : null;
  const revealNextCallHoldStage = () => {
    markCallHoldEdited();
    if (callHoldDecision === 'hold') {
      setCallHoldHeldStages((stages) => [...new Set([...stages, Number(callHoldStage)])].sort((a, b) => a - b));
    }
    setCallHoldStage((stage) => Math.min(3, Number(stage) + 1));
    setCallHoldDecision(null);
  };
  const nightInputFingerprint = JSON.stringify([nightTargetParty, nightCounterParty, nightGainSeat?.id, nightOffsetSeat?.id, nightBudgetVotes]);
  const previousNightInputFingerprint = useRef(nightInputFingerprint);
  useEffect(() => {
    if (previousNightInputFingerprint.current === nightInputFingerprint) return;
    previousNightInputFingerprint.current = nightInputFingerprint;
    setNightStage(0);
  }, [nightInputFingerprint]);
  useEffect(() => {
    if (!nightTouched || nightReplayError || nightReplayInputError
      || previousNightInputFingerprint.current !== nightInputFingerprint
      || !dataReleaseId || !dataReleaseHash) return;
    if (JSON.stringify(scenario.electionNight || null) !== JSON.stringify(nightShareState)) {
      onChange({ ...scenario, electionNight: nightShareState });
    }
  }, [nightTouched, nightReplayError, nightReplayInputError, nightInputFingerprint, dataReleaseId, dataReleaseHash, scenario, nightShareState, onChange]);
  const nightResult = useMemo(() => {
    if (nightReplayInputError) return { error: nightReplayInputError };
    if (!nightGainSeat || !nightOffsetSeat) return { error: 'No eligible seat pair for this party combination. Choose another party pair or use the national scenario controls.' };
    if (nightGainSeat.id === nightOffsetSeat.id) return { error: 'Choose two different seats for the equal-and-opposite transfer.' };
    const amount = Number(nightBudgetVotes);
    if (!Number.isFinite(amount) || amount <= 0 || amount > nightBudgetPool) return { error: 'Choose a transfer amount from 1 to ' + nightBudgetPool + ' votes.' };
    const incomingAvailable = nightGainSeat.simulatedCandidates.filter((row) => row.party === nightCounterParty).reduce((sum, row) => sum + row.share, 0) * nightGainSeat.validVotes;
    const outgoingAvailable = nightOffsetSeat.simulatedCandidates.filter((row) => row.party === nightTargetParty).reduce((sum, row) => sum + row.share, 0) * nightOffsetSeat.validVotes;
    if (amount > incomingAvailable || amount > outgoingAvailable) return { error: 'The chosen pair does not have enough votes in both eligible donor groups for this transfer amount.' };
    const seatOverrides = {
      [nightGainSeat.id]: { method: SEAT_DONOR_TRANSFER_METHOD, sourceParty: nightCounterParty, destinationParty: nightTargetParty, points: amount / nightGainSeat.validVotes * 100 },
      [nightOffsetSeat.id]: { method: SEAT_DONOR_TRANSFER_METHOD, sourceParty: nightTargetParty, destinationParty: nightCounterParty, points: amount / nightOffsetSeat.validVotes * 100 },
    };
    try {
      const projection = simulatePartyShareScenario(electionNightBaseSeats, {
        requestedShares: electionNightBaseline.shares,
        baselineShares: electionNightBaseline,
        geography: 'GB',
        method: PARTY_SCENARIO_METHOD,
        seatOverrides,
      });
      const afterShares = calculateScenarioShares(projection, { geography: 'GB' });
      const totalsUnchanged = Object.keys(electionNightBaseline.shares).every((party) => {
        const before = Number(electionNightBaseline.shares[party] || 0) * electionNightBaseline.validVotes / 100;
        const after = Number(afterShares.shares[party] || 0) * afterShares.validVotes / 100;
        return Math.abs(after - before) < 1e-6;
      });
      return {
        seats: projection,
        byId: new Map(projection.map((seat) => [seat.id, seat])),
        beforeCounts: calculateScenarioSeatCounts(electionNightBaseSeats, { geography: 'GB' }),
        afterCounts: calculateScenarioSeatCounts(projection, { geography: 'GB' }),
        beforeShares: electionNightBaseline.shares,
        afterShares: afterShares.shares,
        validVotes: electionNightBaseline.validVotes,
        budgetUsed: amount,
        budgetRemaining: nightBudgetPool - amount,
        flips: projection.filter((seat) => inScope(seat, 'GB') && seat.scenarioWinnerChanged),
        totalsUnchanged,
        error: '',
      };
    } catch (error) { return { error: error.message || 'The matched transfer could not be applied.' }; }
  }, [nightReplayInputError, nightGainSeat, nightOffsetSeat, nightBudgetVotes, nightCounterParty, nightTargetParty, electionNightBaseSeats, electionNightBaseline]);
  const withdrawalResult = useMemo(() => {
    if (nightReplayInputError) return { error: nightReplayInputError };
    if (!withdrawalEnabled) return null;
    if (!withdrawalSeat || !activeWithdrawnCandidate?.id || !activeWithdrawalRecipient) return { error: 'Choose a constituency, a withdrawing candidate and an eligible recipient.' };
    try {
      const changedSeat = applyCandidateWithdrawal(withdrawalSeat, {
        withdrawnCandidateId: activeWithdrawnCandidate.id,
        recipientParty: activeWithdrawalRecipient,
        transferPercent: withdrawalTransferPercent,
        abstentionPercent: 100 - withdrawalTransferPercent,
      });
      const projection = electionNightBaseSeats.map((seat) => seat.id === changedSeat.id ? changedSeat : seat);
      return { seat: changedSeat, before: electionNightSummary(electionNightBaseSeats), after: electionNightSummary(projection), error: '' };
    } catch (error) { return { error: error.message || 'The withdrawal scenario could not be applied.' }; }
  }, [nightReplayInputError, withdrawalEnabled, withdrawalSeat, activeWithdrawnCandidate, activeWithdrawalRecipient, withdrawalTransferPercent, electionNightBaseSeats]);
  const turnoutResult = useMemo(() => {
    if (nightReplayInputError) return { error: nightReplayInputError };
    if (!turnoutEnabled) return null;
    if (!turnoutSeat || !activeTurnoutPartyA || !activeTurnoutPartyB || activeTurnoutPartyA === activeTurnoutPartyB) {
      return { error: 'Choose a constituency and two different eligible parties for the added votes.' };
    }
    if (!Number.isSafeInteger(Number(turnoutVotes)) || Number(turnoutVotes) < 1 || Number(turnoutVotes) > 5000) {
      return { error: 'Choose between 1 and 5,000 additional ballots.' };
    }
    try {
      const share = Number(turnoutShareA);
      const changedSeat = applyTurnoutShock(turnoutSeat, {
        additionalVotes: Number(turnoutVotes),
        partyComposition: { [activeTurnoutPartyA]: share, [activeTurnoutPartyB]: 100 - share },
      });
      const projection = electionNightBaseSeats.map((seat) => seat.id === changedSeat.id ? changedSeat : seat);
      return { seat: changedSeat, before: electionNightSummary(electionNightBaseSeats), after: electionNightSummary(projection), error: '' };
    } catch (error) { return { error: error.message || 'The turnout scenario could not be applied.' }; }
  }, [nightReplayInputError, turnoutEnabled, turnoutSeat, activeTurnoutPartyA, activeTurnoutPartyB, turnoutShareA, turnoutVotes, electionNightBaseSeats]);
  const inspectSeat = runComparisonSeats.find((seat) => seat.id === inspectSeatId) || runComparisonSeats[0] || null;
  const inspectBaseline = inspectSeat ? baselineById.get(inspectSeat.id) : null;
  const inspectA = inspectSeat ? runA?.byId?.get(inspectSeat.id) : null;
  const inspectB = inspectSeat ? runB?.byId?.get(inspectSeat.id) : null;
  const inspectCurrent = inspectSeat ? (scenarioSeats || []).find((seat) => seat.id === inspectSeat.id) : null;
  const candidateKey = (row) => String(row?.name || row?.party || row?.partyGroup || '') + '|' + String(row?.party || row?.partyGroup || '');
  const inspectCandidateRows = (() => {
    const actual = inspectBaseline?.candidates || [];
    const current = inspectCurrent?.simulatedCandidates || [];
    const a = inspectA?.simulatedCandidates || [];
    const b = inspectB?.simulatedCandidates || [];
    const all = [...actual, ...current, ...a, ...b];
    return [...new Map(all.map((row) => [candidateKey(row), {
      key: candidateKey(row), name: row.name || row.party || row.partyGroup || 'Candidate', party: row.party || row.partyGroup || 'Other',
      declaredVotes: actual.find((item) => candidateKey(item) === candidateKey(row))?.votes,
      currentVotes: current.find((item) => candidateKey(item) === candidateKey(row))?.scenarioVotes,
      aVotes: a.find((item) => candidateKey(item) === candidateKey(row))?.scenarioVotes,
      bVotes: b.find((item) => candidateKey(item) === candidateKey(row))?.scenarioVotes,
    }])).values()];
  })();
  const saveNamedRun = (replace = false) => {
    const name = scenarioRunName.trim();
    if (!name) { setRunSaveStatus('Enter a name before saving.'); return false; }
    if (!dataReleaseId || !dataReleaseHash) { setRunSaveStatus('The verified 2024 release ID and hash are not loaded; a reproducible run cannot be saved yet.'); return false; }
    const replacingSaved = replace && namedRuns.some((run) => run.id === selectedRunId);
    const id = replacingSaved ? selectedRunId : (window.crypto?.randomUUID?.() || String(Date.now()));
    const snapshot = {
      id, name, savedAt: new Date().toISOString(), dataReleaseId, dataReleaseHash,
      electionId: '2024', method, geography, requestedShares: { ...requestedShares },
      regionalShares: scenario.regionalShares || {}, seatOverrides: scenario.seatOverrides || {},
      source: scenario.source || { kind: 'manual', label: 'Manual scenario' }, assumptions: scenario.assumptions || [],
    };
    const next = replacingSaved ? namedRuns.map((run) => run.id === id ? snapshot : run) : [...namedRuns, snapshot].slice(-8);
    if (!saveNamedRuns(next)) { setRunSaveStatus('This browser could not save the named run.'); return false; }
    const shareSnapshot = compactNamedRun(snapshot, baselineByGeography, regionBaselines);
    const previousRun = runBId ? next.find((run) => run.id === runBId) : null;
    const comparisonRuns = replacingSaved
      ? (scenario.comparisonRuns || []).map((run) => run.id === id ? shareSnapshot : run)
      : [...(previousRun ? [compactNamedRun(previousRun, baselineByGeography, regionBaselines)] : []), shareSnapshot].slice(-2);
    onChange({ ...scenario, runName: name, dataReleaseId, dataReleaseHash, comparisonRuns });
    setSelectedRunId(id);
    if (!replacingSaved) {
      if (runBId) setRunAId(runBId); else if (next.length > 1) setRunAId(next[next.length - 2].id);
      setRunBId(id);
    }
    setRunSaveStatus((replacingSaved ? 'Updated ' : 'Saved ') + name + ' for release ' + (dataReleaseId || 'not pinned') + '.');
    return true;
  };
  const loadNamedRun = (run) => {
    if (!run.dataReleaseId || !run.dataReleaseHash) {
      setRunLoadMessage('This run has no verified data-release ID and hash. It was not loaded against possibly newer data.');
      return;
    }
    if ((run.dataReleaseId && dataReleaseId && run.dataReleaseId !== dataReleaseId)
      || (run.dataReleaseHash && dataReleaseHash && run.dataReleaseHash !== dataReleaseHash)) {
      setRunLoadMessage('This run is pinned to ' + (run.dataReleaseId || 'an earlier release') + '. Its archived input is not loaded here, so it was not substituted with the current release. Reopen its pinned share link when that archive is available.');
      return;
    }
    setSelectedRunId(run.id);
    setScenarioRunName(run.name || '');
    setRunLoadMessage('Loaded ' + (run.name || 'named run') + ' with its pinned 2024 inputs.');
    setActiveOverrideId(Object.keys(run.seatOverrides || {})[0] || '');
    onChange({ ...scenario, method: run.method || PARTY_SCENARIO_METHOD, geography: run.geography || 'GB', requestedShares: run.requestedShares, regionalShares: run.regionalShares || {}, seatOverrides: run.seatOverrides || {}, source: run.source, assumptions: run.assumptions || [], runName: run.name || '', dataReleaseId: run.dataReleaseId, dataReleaseHash: run.dataReleaseHash });
  };
  const updateLocalOverride = (patch) => {
    if (!localOverrideSeatId) return;
    const next = { ...localOverrides };
    if (patch?.remove) delete next[localOverrideSeatId];
    else next[localOverrideSeatId] = { ...localOverride, method: SEAT_DONOR_TRANSFER_METHOD, ...patch };
    onChange({ ...scenario, geography, seatOverrides: next });
  };
  const selectOverrideSeat = (seatId) => {
    setActiveOverrideId(seatId);
    if (!seatId || localOverrides[seatId]) return;
    const currentSeat = (scenarioSeats || []).find((seat) => seat.id === seatId) || baselineById.get(seatId);
    const candidateRows = currentSeat?.simulatedCandidates?.length ? currentSeat.simulatedCandidates : (currentSeat?.candidates || []).map((row) => ({ ...row, party: row.party || row.partyGroup, share: Number(row.votes || 0) / (Number(currentSeat?.validVotes) || 1) }));
    const partiesWithVotes = [...new Set(candidateRows.filter((row) => Number(row.share) > 0).map((row) => row.party))];
    const parties = [...new Set(candidateRows.map((row) => row.party).filter(Boolean))];
    const source = partiesWithVotes[0] || parties[0] || '';
    const destination = parties.find((party) => party && party !== source) || '';
    const available = candidateRows.filter((row) => row.party === source).reduce((sum, row) => sum + Number(row.share || 0), 0) * 100;
    const points = Math.min(1, available) || 0.5;
    onChange({ ...scenario, seatOverrides: { ...localOverrides, [seatId]: { method: SEAT_DONOR_TRANSFER_METHOD, sourceParty: source, destinationParty: destination, points } } });
  };

  const manualSource = (source) => source?.kind?.includes('poll')
    ? { ...source, kind: 'poll+manual' }
    : { kind: 'manual', id: 'manual', label: 'Manual scenario' };
  const setShare = (party, value) => {
    onChange({
      ...scenario,
      method,
      geography,
      baselineElection: { id: '2024', label: '2024 general election' },
      requestedShares: { ...requestedShares, [party]: value === '' ? '' : Number(value) },
      source: manualSource(scenario.source),
      assumptions: scenario.assumptions || [
        'National share changes are applied as equal percentage-point deltas wherever each party stood.',
        'Local shares are clipped at zero and rescaled across declared candidates; no candidate entrants, tactical shifts, turnout changes or local evidence are modelled.',
        'Northern Ireland is held at baseline and excluded from this GB scenario.',
      ],
    });
  };
  const saveCurrent = () => saveScenario({ method: scenario.method || PARTY_SCENARIO_METHOD, geography, requestedShares, regionalShares: scenario.regionalShares || {}, seatOverrides: scenario.seatOverrides || {}, dataReleaseId, dataReleaseHash, runName: scenario.runName || '', savedAt: new Date().toISOString(), source: scenario.source || { kind: 'manual', label: 'Manual scenario' }, assumptions: scenario.assumptions || [] });
  const changeGeography = (next) => onChange({ ...scenario, method, geography: next, requestedShares: null, regionalShares: {}, seatOverrides: {}, source: { kind: 'manual', id: 'baseline-' + next, label: '2024 ' + next + ' baseline' }, assumptions: ['Seats outside the selected geography stay at the 2024 baseline.'] });
  const toggleRegional = () => {
    const regionalShares = { ...(scenario.regionalShares || {}) };
    if (regionalEnabled) delete regionalShares[regionalCountry]; else regionalShares[regionalCountry] = { ...regionalBaseShares };
    onChange({ ...scenario, geography: 'GB', regionalShares, source: scenario.source?.kind === 'poll' ? { ...scenario.source, kind: 'poll+manual-regional' } : { kind: 'manual', id: 'manual-regional', label: 'Manual country assumptions' }, assumptions: ['Manual country-specific overrides use that country’s own 2024 baseline. No sourced regional polling series is included.'] });
  };
  const setRegionalShare = (party, value) => onChange({ ...scenario, geography: 'GB', regionalShares: { ...(scenario.regionalShares || {}), [regionalCountry]: { ...regionalRequestedShares, [party]: value === '' ? '' : Number(value) } }, source: scenario.source?.kind === 'poll' ? { ...scenario.source, kind: 'poll+manual-regional' } : { kind: 'manual', id: 'manual-regional', label: 'Manual country assumptions' }, assumptions: scenario.assumptions?.length ? scenario.assumptions : ['Manual country-specific overrides use that country’s own 2024 baseline. No sourced regional polling series is included.'] });

  const chartWidth = 310;
  const chartHeight = 96;
  const chartMax = Math.max(1, ...sensitivity.map((row) => row.seats));
  let chartConnected = false;
  const chartPath = sensitivity.map((row, index) => {
    if (row.seats === null) { chartConnected = false; return ''; }
    const x = sensitivity.length <= 1 ? 0 : index * chartWidth / (sensitivity.length - 1);
    const y = chartHeight - (row.seats / chartMax) * (chartHeight - 12) - 4;
    const command = chartConnected ? 'L' : 'M';
    chartConnected = true;
    return command + x + ' ' + y;
  }).filter(Boolean).join(' ');

  if (!baseline || !seats?.length) return <p className="hint" role="status">Loading the 2024 constituency baseline…</p>;

  const localOverrideEligibleSeats = scopedSeats.filter((seat) => Number(seat.validVotes) > 0
    && new Set((seat.candidates || []).map((row) => row.partyGroup || row.party).filter(Boolean)).size > 1)
    .sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));

  const openSeats = (changes) => {
    setSeatFilter(changes ? 'changes' : 'close');
    setRegion('');
    setSeatQuery('');
    setLimit(40);
    changeSection('seats');
  };
  const applyTransfer = (from, to, points) => {
    if (!complete || !from || !to || from === to || !points) return;
    const inputs = transferScenarioInputs(requestedShares, scenario.regionalShares, from, to, points);
    onChange({ ...scenario, ...inputs, method, geography, source: manualSource(scenario.source) });
    changeSection('shares');
  };
  const reset = () => onChange({ ...scenario, requestedShares: null, regionalShares: {}, seatOverrides: {},
    source: { kind: 'manual', id: 'baseline', label: '2024 baseline shares' }, assumptions: [] });
  const error = !shareVectorComplete ? 'Complete all party shares and bring the total to 100% to see the projection.'
    : !regionalComplete ? 'Check the country overrides. Each country’s shares must total 100%.' : scenarioError;
  const overrides = Object.keys(localOverrides);
  const countryOverrides = Object.keys(scenario.regionalShares || {});
  return <div className="scenario-lab analysis-stack">
    <ActivityNav label="Scenario tools" sections={SECTIONS} current={section} onChange={changeSection} />
    {!['night', 'runs'].includes(section) && <div className="paper analysis-options scenario-options">
      <label className="scenario-scope-control">Scenario scope<select value={geography} onChange={(event) => changeGeography(event.target.value)}><option value="GB">Great Britain · 632 seats</option><option value="NI">Northern Ireland · 18 seats</option><option value="UK">United Kingdom · 650 seats</option></select></label>
      <label className="scenario-method-control">Allocation method<select aria-label="Allocation method" value={method} onChange={(event) => onChange({ ...scenario, method: event.target.value, assumptions: [] })}>{PARTY_SCENARIO_METHODS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>

      <p className="note">{methodInfo.description} This models a hypothetical change to the 2024 result.</p>
    </div>}
    {section !== 'night' && (countryOverrides.length > 0 || overrides.length > 0 || scenario.source?.kind?.includes('poll')) &&
      <div className="row scenario-active">
        {scenario.source?.kind?.includes('poll') && <span>
          {scenario.source.kind === 'poll' ? 'Poll input' : 'Adjusted poll'} · {/^(https?):\/\//i.test(scenario.source.url) ?
            <a href={scenario.source.url} target="_blank" rel="noreferrer">{scenario.source.label || 'Polling snapshot'}</a> :
            scenario.source.label || 'Polling snapshot'} {scenario.source.date}</span>}
        {countryOverrides.length > 0 && <button className="link" onClick={() => changeSection('shares')}>Country overrides · {countryOverrides.join(', ')}</button>}
        {overrides.length > 0 && <button className="link" onClick={() => changeSection('transfers')}>Local transfers · {overrides.length}</button>}
      </div>}
    {section === 'shares' && <>
      <div className="scenario-columns">
        <SharesEditor key={geography} parties={parties} baseline={baselineShares} shares={requestedShares}
          achieved={error ? {} : achieved.shares} change={setShare} reset={reset} total={shareTotal}
          complete={shareVectorComplete} apply={applyTransfer} openTransfers={() => changeSection('transfers')} />
        <SeatProjection counts={counts} changed={changedSeats} seats={scopedSeats.length} geography={geographyLabel}
          onView={openSeats} error={error} onApply={onApply} canApply={canApplyMap} applied={applied} />
      </div>
      {geography === 'GB' && <details className="regional-assumption paper" open={countryOverrides.length > 0}>
        <summary>Country overrides for England, Scotland and Wales</summary>
        <p className="note">An override replaces the GB inputs for that country. Start from its own 2024 shares. The calibrated method must match both the country totals and the GB total.</p>
        <div className="row">
        <label className="scenario-control">Country<select value={regionalCountry} onChange={(event) => setRegionalCountry(event.target.value)}>{COUNTRY_SCOPES.map((item) => <option key={item}>{item}</option>)}</select></label>
        <p className="note">{regionalCountry}: {num(regionBaselines?.[regionalCountry]?.validVotes || 0)} valid votes · {num(regionBaselines?.[regionalCountry]?.includedSeats || 0)} seats.</p>
        <button type="button" className="secondary-action" onClick={toggleRegional}>{regionalEnabled ? 'Remove ' + regionalCountry + ' override' : 'Add ' + regionalCountry + ' override'}</button>
        </div>
        {regionalEnabled && <><p className={regionalComplete ? 'share-total valid' : 'share-total invalid'}>Country input total: {shareVectorTotal(regionalRequestedShares).toFixed(1)}% {regionalComplete ? '· complete' : '· adjust to 100%'}</p>
          <table className="scenario-shares">
            <thead><tr><th>Party</th><th>{regionalCountry} 2024</th><th>Requested</th><th>Change (pp)</th></tr></thead>
            <tbody>{parties.map((party) => <tr key={party}>
              <th scope="row"><span><PartyDot party={party} />{party}</span></th>
              <td>{pct(regionalBaseShares[party] / 100)}</td>
              <td><ShareInput party={party} value={regionalRequestedShares[party]} onChange={setRegionalShare} country={regionalCountry} /></td>
              <td>{pp(((Number(regionalRequestedShares[party]) || 0) - regionalBaseShares[party]) / 100, 1)}</td>
            </tr>)}</tbody>
          </table>
        </>}
      </details>}
    </>}
    {section === 'seats' && <section className="paper scenario-outcomes">
      <div className="section-line"><h2>Close seats and winner changes</h2>
        <button className="btn" disabled={Boolean(error) || !canApplyMap} onClick={() => onApply(true)}>Show scenario on map <ArrowRight /></button>
      </div>
      <div className="scenario-seat-filters">
        <label><span >Search projected seats</span><input type="search" placeholder="Search constituency, party or region" value={seatQuery} onChange={(event) => { setSeatQuery(event.target.value); setLimit(40); }} /></label>
        <label><span >Filter seats</span><select value={seatFilter} onChange={(event) => { setSeatFilter(event.target.value); setLimit(40); }}><option value="close">Within 5 pp</option><option value="changes">Winner changes</option><option value="all">All {geographyLabel} seats</option></select></label>
        <label><span >Filter region</span><select value={region} onChange={(event) => { setRegion(event.target.value); setLimit(40); }}><option value="">All areas</option>{regions.map((item) => <option key={item}>{item}</option>)}</select></label>
      </div>
      <p className="note" role="status">{error || (num(displayedSeats.length) + ' matching seats · closest margins first')}</p>
      {!error && !displayedSeats.length && <button className="link" onClick={() => {
        setRegion(''); setSeatQuery(''); setSeatFilter('all');
      }}>See all seats in {geographyLabel}</button>}
      {!error && <ul className="scenario-seat-list">{displayedSeats.slice(0, limit).map((seat) => {
        const base = baselineById.get(seat.id);
        const winner = seat.simulatedCandidates?.[0];
        return <li key={seat.id}><button type="button" onClick={() => onSelectSeat?.(seat)}>
          <strong>{seat.name}<small>{seat.region}</small></strong>
          <span><PartyDot party={base?.partyGroup} />{base?.partyGroup}</span>
          <ArrowRight size={16} />
          <span><PartyDot party={seat.projectedParty} />{seat.projectedParty}</span>
          <span>{winner?.name || winner?.party || 'Candidate'}<small>Lead of {marginPoints(seat)?.toFixed(2) ?? '—'} pp</small></span>
          <ChevronRight size={17} />
        </button></li>;
      })}</ul>}
      {displayedSeats.length > limit && <button type="button" className="secondary-action" onClick={() => setLimit((value) => value + 40)}>Show 40 more</button>}
    </section>}
    {section === 'transfers' && <>
      {!complete && <div className="boundary-warning">{error} <button className="link" onClick={() => changeSection('shares')}>Edit party shares</button></div>}
      <div className="scenario-columns">
        <section className="paper scenario-transfer">
          <h2>Transfer support</h2>
          <p className="note">Preview the effect of moving up to ten percentage points between two parties across {geographyLabel}. Active country inputs also change, up to the available donor share.</p>
      <div className="sensitivity-controls">
        <label>From<select value={sourceParty} onChange={(event) => setSourceParty(event.target.value)}>{parties.map((party) => <option key={party}>{party}</option>)}</select></label>
        <ArrowRightLeft size={18} />
        <label>To<select value={destinationParty} onChange={(event) => setDestinationParty(event.target.value)}>{parties.filter((party) => party !== sourceParty).map((party) => <option key={party}>{party}</option>)}</select></label>
      </div>
      {sourceParty === destinationParty && <p className="note">Choose two different parties to compare a transfer.</p>}
          {!maxTransfer && <p className="note">Choose a party with a positive share.</p>}
          {previewTransfer && <>
      <label className="scenario-control">
        <span>Transfer {Math.min(transfer, maxTransfer).toFixed(1)} points · {destinationParty}: {transferAtCurrent.seats ?? '—'} projected seats · {transferAtCurrent.flips ?? '—'} changed winners</span>
        <input type="range" min="0" max={maxTransfer || 1} step="0.5" disabled={!maxTransfer || sourceParty === destinationParty} value={Math.min(transfer, maxTransfer)} onChange={(event) => setTransfer(Number(event.target.value))} />
      </label>
            {transferAtCurrent.error && <p className="boundary-warning">{transferAtCurrent.error}</p>}
            <button className="btn primary" disabled={!transfer || Boolean(transferAtCurrent.error)}
              onClick={() => applyTransfer(sourceParty, destinationParty, Math.min(transfer, maxTransfer))}>Apply transfer to shares <ArrowRight /></button>
            <h3>Projected seats for {destinationParty}</h3>
      <svg className="sensitivity-chart" viewBox={'-14 -12 ' + (chartWidth + 28) + ' ' + (chartHeight + 36)} role="img" aria-label={'Sensitivity of ' + destinationParty + ' seat total as support transfers from ' + sourceParty}>
        <line x1="0" y1={chartHeight} x2={chartWidth} y2={chartHeight} />
        <path d={chartPath} />
        {sensitivity.map((row, index) => {
          const x = sensitivity.length <= 1 ? 0 : index * chartWidth / (sensitivity.length - 1);
          const y = row.seats === null ? chartHeight : chartHeight - (row.seats / chartMax) * (chartHeight - 12) - 4;
          return <g key={row.points}>{row.seats === null ? <text x={x} y={y - 4} textAnchor="middle" aria-label="No feasible allocation">×</text> : <><circle cx={x} cy={y} r="3" /><text x={x} y={y - 8} textAnchor="middle">{num(row.seats)}</text></>}<text x={x} y={chartHeight + 15} textAnchor="middle">{Number(row.points.toFixed(2))}</text></g>;
        })}
      </svg>
            <p className="note">Transfer in percentage points. A cross means the model cannot allocate those shares.</p>
      <div className="compare-table-wrap sensitivity-table-wrap"><table className="compare-table"><caption className="sr-only">Support transfer sensitivity and projected seat outcomes</caption><thead><tr><th scope="col">Transfer pp</th><th scope="col">{destinationParty} seats</th><th scope="col">Winner changes</th></tr></thead><tbody>{sensitivity.map((row) => <tr key={row.points}><th scope="row">{Number(row.points.toFixed(2))}</th><td className="num">{row.seats === null ? '—' : num(row.seats)}</td><td className="num">{row.flips === null ? '—' : num(row.flips)}</td></tr>)}</tbody></table></div>
          </>}
        </section>
        <section className="paper scenario-local-workspace">
          <h2>Local transfers</h2>
          <p className="note">Choose a constituency to add a one-point transfer between declared candidates. Adjust the parties and amount, then check how much it takes to change the winner.</p>
          {overrides.length > 0 && <div className="override-list">{overrides.map((id) => <button key={id} type="button"
            className={'btn' + (id === localOverrideSeatId ? ' selected' : '')} onClick={() => selectOverrideSeat(id)}>
            {baselineById.get(id)?.name || id}</button>)}</div>}
          {error && <p className="boundary-warning">{error}</p>}
        <label className="scenario-control">Override constituency<select disabled={!complete} value={localOverrideSeatId} onChange={(event) => selectOverrideSeat(event.target.value)}>
          <option value="">Choose an eligible {geographyLabel} seat</option>
          {localOverrideEligibleSeats.map((seat) => <option key={seat.id} value={seat.id}>{seat.name} - {seat.region || seat.country}</option>)}
        </select></label>
        {localOverrideSeatId && localOverride && <>
          <p className="note">{num(Object.keys(localOverrides).length)} local override{Object.keys(localOverrides).length === 1 ? '' : 's'} active. {localOverrideSeat?.name}: donor share available under the current national method is {localSourceAvailable.toFixed(1)}%.</p>
          <div className="sensitivity-controls">
            <label>From<select aria-label="Local transfer donor party" value={localOverride.sourceParty || ''} onChange={(event) => updateLocalOverride({ sourceParty: event.target.value })}>{localParties.map((party) => <option key={party}>{party}</option>)}</select></label>
            <span aria-hidden="true">to</span>
            <label>To<select aria-label="Local transfer recipient party" value={localOverride.destinationParty || ''} onChange={(event) => updateLocalOverride({ destinationParty: event.target.value })}>{localParties.filter((party) => party !== localOverride.sourceParty).map((party) => <option key={party}>{party}</option>)}</select></label>
          </div>
          <div className="scenario-control">Transfer <strong>{Number(localOverride.points || 0).toFixed(1)} percentage points</strong>
            <input aria-label="Local transfer slider" type="range" min="0.1" max={Math.max(0.1, localSourceAvailable)} step="0.1" value={Math.min(Number(localOverride.points || 0.1), Math.max(0.1, localSourceAvailable))} onChange={(event) => updateLocalOverride({ points: Number(event.target.value) })} />
            <input type="number" aria-label="Local transfer percentage points" min="0.1" max={localSourceAvailable} step="0.1" value={localOverride.points ?? ''} onChange={(event) => updateLocalOverride({ points: event.target.value === '' ? '' : Number(event.target.value) })} />
          </div>
          <p className="note">{currentOverrideSeat?.scenarioWinnerChanged ? 'This local transfer changes the projected winner from ' + currentOverrideSeat.scenarioBaselineParty + ' to ' + currentOverrideSeat.projectedParty + '.' : 'This local transfer does not change the projected winner at the current value.'} Projected margin: {num(seatMarginVotes(currentOverrideSeat))} modelled votes. Eligible candidate list and valid-vote total are fixed.</p>
          <button type="button" className="link" onClick={() => updateLocalOverride({ remove: true })}>Remove override for {localOverrideSeat?.name}</button>
          <h4>Find local tipping points</h4>
          <p className="note">Sweep a chosen donor-transfer interval in 0.1-point steps. Every winner transition in the interval is shown; this is deterministic sensitivity, not a forecast or probability.</p>
          <div className="scenario-sweep-controls">
            <label>From (points)<input type="number" min="0" max={sweepMax} step="0.1" value={sweepFrom} onChange={(event) => setSweepFrom(Number(event.target.value))} /></label>
            <label>To (points)<input type="number" min="0" max={sweepMax} step="0.1" value={sweepTo} onChange={(event) => setSweepTo(Number(event.target.value))} /></label>
          </div>
          {sweepStart > sweepMax || sweepEnd < sweepStart ? <p className="share-total invalid" role="alert">The interval must be ordered and within 0 to {sweepMax.toFixed(1)} available donor points.</p>
            : localSweep.error ? <p className="scenario-model-error" role="alert">{localSweep.error}</p>
              : localSweep.changes.length ? <ul className="scenario-tipping-list">{localSweep.changes.map((change, index) => <li key={index}>At about {change.points.toFixed(1)} points: {change.from} to {change.winner}{change.tied ? ' (exact tie; source order selects the winner)' : ''}; margin {num(change.marginVotes)} modelled votes.</li>)}</ul>
                : <p className="note">No winner flip from {sweepStart.toFixed(1)} to {sweepEnd.toFixed(1)} points. {localSweep.rows[0]?.winner || 'No result'} remains ahead.</p>}
        </>}
        </section>
      </div>
    </>}
    {section === 'runs' && <section className="paper scenario-run-workspace">
      <h2>Compare saved runs</h2>
      {privateMode ? <p className="note">Browser saves are off in a private session. Use the private library below to keep your work.</p> : <>
        <p className="note">Keep up to eight sets of inputs in this browser. Compare two on the same release and inspect the modelled votes for any constituency. Shared links include the names and inputs of selected runs.</p>
        <div className="scenario-run-toolbar">
          <label>Run name<input type="text" maxLength="72" value={scenarioRunName} onChange={(event) => setScenarioRunName(event.target.value)} placeholder="e.g. Uniform change, then local transfer" /></label>
          <button type="button" className="btn primary" disabled={Boolean(error) || !scenarioRunName.trim() || !dataReleaseId || !dataReleaseHash} onClick={() => saveNamedRun(false)}>Save as new run</button>
          <button type="button" className="secondary-action" disabled={!selectedRunId || Boolean(error) || !scenarioRunName.trim() || !dataReleaseId || !dataReleaseHash} onClick={() => saveNamedRun(true)}>Update loaded run</button>
        </div>
        {namedRuns.length > 0 && <ul className="scenario-run-list" aria-label="Saved scenario runs">
          {namedRuns.map((run) => <li key={run.id}>
            <span><strong>{run.name}</strong><small>{run.method || PARTY_SCENARIO_METHOD} · {run.geography || 'GB'} · {run.dataReleaseId || 'legacy run without a data pin'}</small></span>
            <button type="button" className="link" disabled={Boolean(!run.dataReleaseId || !run.dataReleaseHash || (run.dataReleaseId && dataReleaseId && run.dataReleaseId !== dataReleaseId) || (run.dataReleaseHash && dataReleaseHash && run.dataReleaseHash !== dataReleaseHash))} onClick={() => { loadNamedRun(run); changeSection('shares'); }}>Load to edit</button>
            <button type="button" className="link" aria-label={'Remove saved run ' + run.name} onClick={() => {
              const next = namedRuns.filter((item) => item.id !== run.id);
              saveNamedRuns(next);
              onChange({ ...scenario, comparisonRuns: (scenario.comparisonRuns || []).filter((item) => item.id !== run.id) });
              if (selectedRunId === run.id) setSelectedRunId('');
              if (runAId === run.id) setRunAId('');
              if (runBId === run.id) setRunBId('');
            }}>Remove</button>
          </li>)}
        </ul>}
        {runSaveStatus && <p className="note" role="status">{runSaveStatus}</p>}
        {runLoadMessage && <p className="note" role="status">{runLoadMessage}</p>}
        {error && <p className="boundary-warning">{error}</p>}
      </>}
        {availableRuns.length >= 2 && <details open className="scenario-run-comparison">
          <summary>Compare named runs and inspect a seat calculation</summary>
          <div className="scenario-run-pickers">
            <label>Run A<select value={runAId} onChange={(event) => setRunAId(event.target.value)}><option value="">Choose a run</option>{availableRuns.map((run) => <option key={run.id} value={run.id}>{run.name}</option>)}</select></label>
            <label>Run B<select value={runBId} onChange={(event) => setRunBId(event.target.value)}><option value="">Choose a run</option>{availableRuns.map((run) => <option key={run.id} value={run.id}>{run.name}</option>)}</select></label>
          </div>
          {(runA?.error || runB?.error) && <p className="scenario-model-error" role="status">{runA?.error || runB?.error}</p>}
          {runA && runB && !runsComparable && !runA.error && !runB.error && <p className="note">Choose two runs pinned to the same 2024 release and geography. Great Britain scope excludes Northern Ireland.</p>}
          {runsComparable && <>
            <p className="note">{runA.run.geography === 'NI' ? 'Northern Ireland, 18 seats' : runA.run.geography === 'GB' ? 'Great Britain, 632 seats; Northern Ireland held at the declared baseline' : 'United Kingdom, 650 seats; NI seats are included only through their own declared 2024 constituency votes'} · release {runA.run.dataReleaseId}</p>
            <div className="compare-table-wrap"><table className="compare-table"><caption>Projected seat totals by named run</caption><thead><tr><th scope="col">Party</th><th scope="col">{runA.run.name}</th><th scope="col">{runB.run.name}</th><th scope="col">B minus A</th></tr></thead><tbody>{runComparisonRows.map((row) => <tr key={row.party}><th scope="row">{row.party}</th><td className="num">{num(row.a)}</td><td className="num">{num(row.b)}</td><td className="num">{row.b - row.a > 0 ? '+' : ''}{num(row.b - row.a)}</td></tr>)}</tbody></table></div>
            <label className="scenario-control">Inspect constituency<select value={inspectSeat?.id || ''} onChange={(event) => setInspectSeatId(event.target.value)}>{scopedSeats.map((seat) => <option key={seat.id} value={seat.id}>{seat.name} · {seat.region || seat.country}</option>)}</select></label>
            {inspectSeat && <div className="scenario-seat-calculation">
              <h4>{inspectSeat.name}</h4>
              <p className="note">Declared 2024: {inspectBaseline?.member || inspectBaseline?.partyGroup} ({inspectBaseline?.partyGroup}), margin {num(inspectBaseline?.majority)} votes. Current editor: {inspectCurrent?.simulatedCandidates?.[0]?.party || inspectCurrent?.projectedParty} · {num(seatMarginVotes(inspectCurrent))} modelled margin votes.</p>
              <p className="note">{runA.run.name}: {inspectA?.simulatedCandidates?.[0]?.party || 'no result'} · {num(seatMarginVotes(inspectA))} modelled margin votes; {runA.run.seatOverrides?.[inspectSeat.id] ? 'local donor transfer: ' + runA.run.seatOverrides[inspectSeat.id].points + ' points from ' + runA.run.seatOverrides[inspectSeat.id].sourceParty + ' to ' + runA.run.seatOverrides[inspectSeat.id].destinationParty : PARTY_SCENARIO_METHODS.find((item) => item.id === runA.run.method)?.label || runA.run.method}.</p>
              <p className="note">{runB.run.name}: {inspectB?.simulatedCandidates?.[0]?.party || 'no result'} · {num(seatMarginVotes(inspectB))} modelled margin votes; {runB.run.seatOverrides?.[inspectSeat.id] ? 'local donor transfer: ' + runB.run.seatOverrides[inspectSeat.id].points + ' points from ' + runB.run.seatOverrides[inspectSeat.id].sourceParty + ' to ' + runB.run.seatOverrides[inspectSeat.id].destinationParty : PARTY_SCENARIO_METHODS.find((item) => item.id === runB.run.method)?.label || runB.run.method}.</p>
              <div className="compare-table-wrap"><table className="compare-table"><caption>Declared and modelled candidate votes in {inspectSeat.name}</caption><thead><tr><th scope="col">Candidate</th><th scope="col">Party</th><th scope="col">Declared 2024 votes</th><th scope="col">Current scenario votes</th><th scope="col">{runA.run.name}</th><th scope="col">{runB.run.name}</th></tr></thead><tbody>{inspectCandidateRows.map((row) => <tr key={row.key}><th scope="row">{row.name}</th><td>{row.party}</td><td className="num">{row.declaredVotes === undefined ? '·' : num(row.declaredVotes)}</td><td className="num">{row.currentVotes === undefined ? '·' : num(row.currentVotes)}</td><td className="num">{row.aVotes === undefined ? '·' : num(row.aVotes)}</td><td className="num">{row.bVotes === undefined ? '·' : num(row.bVotes)}</td></tr>)}</tbody></table></div>
              <p className="note">{runA.run.name}: {inspectA?.scenarioWinnerChanged ? 'winner flips from ' + inspectBaseline?.partyGroup + ' to ' + inspectA.projectedParty : 'no winner flip; ' + (inspectA?.projectedParty || 'no result') + ' holds the seat'}. {runB.run.name}: {inspectB?.scenarioWinnerChanged ? 'winner flips from ' + inspectBaseline?.partyGroup + ' to ' + inspectB.projectedParty : 'no winner flip; ' + (inspectB?.projectedParty || 'no result') + ' holds the seat'}.</p>
              <p className="note">Scenario votes are rounded from modelled candidate shares with the declared valid-vote total held fixed. A tie follows the source candidate order. These are deterministic illustrations, not probability estimates.</p>
              {!error && <button className="link" onClick={() => onSelectSeat?.(inspectCurrent || inspectBaseline)}>Inspect seat under current inputs <ChevronRight /></button>}
            </div>}
          </>}
        </details>}
      {!privateMode && <details className="scenario-quick-save">
        <summary>Keep a reference for the current scenario</summary>
        <p className="note">Keep one reference on this device to compare against later changes. Saving again replaces it.</p>
      <div className="scenario-save-row">
        <button type="button" className="secondary-action" disabled={Boolean(error) || !dataReleaseId || !dataReleaseHash} onClick={saveCurrent}>Save comparison</button>
        {savedScenario && savedCompatible && <button type="button" className="link" onClick={() => onChange({ ...scenario, method: savedScenario.method || PARTY_SCENARIO_METHOD, geography, requestedShares: savedScenario.requestedShares, regionalShares: savedScenario.regionalShares || {}, seatOverrides: savedScenario.seatOverrides || {}, source: savedScenario.source, assumptions: savedScenario.assumptions || [], runName: savedScenario.runName || '', dataReleaseId: savedScenario.dataReleaseId, dataReleaseHash: savedScenario.dataReleaseHash })}>Load saved inputs</button>}
        {savedScenario && !savedCompatible && <span className="note">{!savedPinned ? 'Saved comparison has no data release pin and is not replayed.' : !savedReleaseMatches ? 'Saved comparison uses a different data release; reopen its pinned share link when available.' : 'Saved scenario uses ' + savedScenario.geography + '; switch scope to load.'}</span>}
        {savedScenario && savedCompatible && <span className="note">Saved: {savedChanges} winner changes · {num(savedCount?.Labour || 0)} Labour seats</span>}
      </div>
      {savedCount && savedCompatible && !error && <details className="scenario-saved-comparison"><summary>Saved versus current party seat totals</summary>
        <div className="compare-table-wrap"><table className="compare-table"><thead><tr><th scope="col">Party</th><th scope="col">Current</th><th scope="col">Saved</th><th scope="col">Saved − current</th></tr></thead><tbody>{savedComparisonRows.map((row) => <tr key={row.party}><th scope="row">{row.party}</th><td className="num">{num(row.current)}</td><td className="num">{num(row.saved)}</td><td className="num">{row.saved - row.current > 0 ? '+' : ''}{num(row.saved - row.current)}</td></tr>)}</tbody></table></div>
      </details>}
      </details>}
    </section>}
    {section === 'night' && <section className="election-night-lab analysis-stack" onChangeCapture={(event) => {
        setNightTouched(true);
        if (!event.target.closest?.('.call-hold-card')) setNightEdited(true);
      }}>
      <div className="paper">
        <h2>Can a party win a seat without gaining votes nationally?</h2>
        <p className="note">Move the same number of votes in opposite directions in two seats. Each exercise here starts from the declared 2024 results in Great Britain, independently of your scenario. The counts are hypothetical.</p>
        <div className="election-night-controls">
          <label>Party to gain a seat<select value={nightTargetParty} onChange={(event) => setNightTargetParty(event.target.value)}>{nightParties.map((party) => <option key={party}>{party}</option>)}</select></label>
          <label>Offset from this party<select value={nightCounterParty} onChange={(event) => setNightCounterParty(event.target.value)}>{nightParties.filter((party) => party !== nightTargetParty).map((party) => <option key={party}>{party}</option>)}</select></label>
          <label>Receiving seat<select value={nightGainSeat?.id || ''} onChange={(event) => setNightGainSeatId(event.target.value)}><option value="">Choose an eligible seat</option>{nightIncomingOptions.map((seat) => <option key={seat.id} value={seat.id}>{seat.name} - {seat.region || seat.country}</option>)}</select></label>
          <label>Offsetting seat<select value={nightOffsetSeat?.id || ''} onChange={(event) => setNightOffsetSeatId(event.target.value)}><option value="">Choose an eligible seat</option>{nightOffsetOptions.map((seat) => <option key={seat.id} value={seat.id}>{seat.name} - {seat.region || seat.country}</option>)}</select></label>
        </div>
        <label className="scenario-control">Matched transfer: {num(nightBudgetVotes)} votes each way from a {num(nightBudgetPool)}-vote pool
          <input type="range" min="1" max={nightBudgetPool} step="1" value={nightBudgetVotes} onChange={(event) => setNightBudgetVotes(Number(event.target.value))} />
        </label>
        <p className="note">Eligible receiving seats: {num(nightIncomingOptions.length)} where {nightCounterParty} leads {nightTargetParty} by fewer than {num(nightBudgetPool * 2)} votes and both candidates stood. Eligible offset seats: {num(nightOffsetOptions.length)} where {nightTargetParty} leads by more than {num(nightBudgetPool * 2)} votes. Seat pairs must differ.</p>
        {nightResult.error && <p className="scenario-model-error" role="status">{nightResult.error}</p>}
        {nightStage === 0 && !nightResult.error && <button type="button" className="primary-action" onClick={() => { setNightTouched(true); setNightEdited(true); setNightStage(1); }}>Reveal first seat call</button>}
        {nightStage >= 1 && nightResult.seats && <div className="election-night-call" aria-live="polite">
          <h4>First call: {nightGainSeat.name}</h4>
          <p>Matched transfer: {nightCounterParty} to {nightTargetParty}. Winner: {nightResult.byId.get(nightGainSeat.id)?.projectedParty}; {nightResult.byId.get(nightGainSeat.id)?.scenarioWinnerChanged ? 'seat flips' : 'no flip'}; projected margin {num(seatMarginVotes(nightResult.byId.get(nightGainSeat.id)))} modelled votes.</p>
          {nightStage === 1 && <><p className="note">The paired national total remains hidden until the equal-and-opposite seat call is revealed.</p><button type="button" className="primary-action" onClick={() => { setNightTouched(true); setNightEdited(true); setNightStage(2); }}>Reveal offsetting seat</button></>}
        </div>}
        {nightStage >= 2 && nightResult.seats && <div className="election-night-results" aria-live="polite">
          <div className="election-night-call"><h4>Offsetting call: {nightOffsetSeat.name}</h4><p>Matched transfer: {nightTargetParty} to {nightCounterParty}. Winner: {nightResult.byId.get(nightOffsetSeat.id)?.projectedParty}; {nightResult.byId.get(nightOffsetSeat.id)?.scenarioWinnerChanged ? 'seat flips' : 'no flip'}; projected margin {num(seatMarginVotes(nightResult.byId.get(nightOffsetSeat.id)))} modelled votes.</p></div>
          <p className={nightResult.totalsUnchanged && (nightResult.afterCounts[nightTargetParty] || 0) > (nightResult.beforeCounts[nightTargetParty] || 0) ? 'share-total valid' : 'share-total'} role="status">{nightResult.totalsUnchanged ? ((nightResult.afterCounts[nightTargetParty] || 0) - (nightResult.beforeCounts[nightTargetParty] || 0) > 0 ? nightTargetParty + ' gains ' + num((nightResult.afterCounts[nightTargetParty] || 0) - (nightResult.beforeCounts[nightTargetParty] || 0)) + ' seat(s) with no national vote gain.' : 'National party vote totals are unchanged, but the target party does not net a seat gain.') : 'National totals changed beyond the rounding tolerance; do not treat this transfer as vote-neutral.'}</p>
          <p className="note">Budget used: {num(nightResult.budgetUsed)} of {num(nightBudgetPool)} matched votes. Remaining: {num(nightResult.budgetRemaining)}. Every constituency keeps its valid-vote total; the exact same vote count moves in the opposite direction in the second seat.</p>
          <h4>All seat calls</h4>
          {nightResult.flips.length ? <ul className="scenario-tipping-list">{nightResult.flips.map((seat) => <li key={seat.id}>{seat.name}: {seat.scenarioBaselineParty} to {seat.projectedParty}; margin {num(seatMarginVotes(seat))} modelled votes.</li>)}</ul> : <p className="note">No seat flips in this transfer pair.</p>}
          <div className="compare-table-wrap"><table className="compare-table"><caption>Great Britain national totals before and after the matched transfer</caption><thead><tr><th scope="col">Party</th><th scope="col">2024 declared votes</th><th scope="col">Scenario votes</th><th scope="col">Seat change</th></tr></thead><tbody>{nightParties.map((party) => {
            const beforeVotes = Math.round((Number(nightResult.beforeShares[party] || 0) / 100) * nightResult.validVotes);
            const afterVotes = Math.round((Number(nightResult.afterShares[party] || 0) / 100) * nightResult.validVotes);
            const seatsChange = (nightResult.afterCounts[party] || 0) - (nightResult.beforeCounts[party] || 0);
            return <tr key={party}><th scope="row">{party}</th><td className="num">{num(beforeVotes)}</td><td className="num">{num(afterVotes)}</td><td className="num">{seatsChange > 0 ? '+' : ''}{num(seatsChange)}</td></tr>;
          })}</tbody></table></div>
          <p className="note">National vote totals are calculated from the unrounded modelled vote shares and displayed to the nearest vote. This historical sandbox does not alter the analytical scenario currently shown on the map.</p>
          <button type="button" className="secondary-action" onClick={() => { setNightTouched(true); setNightEdited(true); setNightStage(0); }}>Reset staged reveal</button>
        </div>}
      </div>
        <fieldset className="paper election-night-card">
          <legend>Candidate withdrawal — separate what-if</legend>
          <label className="election-night-toggle"><input type="checkbox" checked={withdrawalEnabled} onChange={(event) => setWithdrawalEnabled(event.target.checked)} /> Apply this independent scenario card</label>
          <p className="note">Remove a declared party candidate in one Great Britain seat. Choose what share of that candidate’s modelled votes transfers to another party; the remainder explicitly abstains. This card is separate from the staged matched-transfer challenge and the turnout card.</p>
          {withdrawalEnabled && <>
            <div className="election-night-controls">
              <label>Constituency<select value={withdrawalSeat?.id || ''} onChange={(event) => setWithdrawalSeatId(event.target.value)}>{nightCardSeatOptions.map((seat) => <option key={seat.id} value={seat.id}>{seat.name} — {seat.region || seat.country}</option>)}</select></label>
              <label>Withdrawing candidate<select value={activeWithdrawnCandidate?.id || ''} onChange={(event) => setWithdrawnCandidateId(event.target.value)}>{withdrawalCandidates.map((row) => <option key={row.id} value={row.id}>{row.name || row.party} — {row.party}</option>)}</select></label>
              <label>Recipient party<select value={activeWithdrawalRecipient} onChange={(event) => setWithdrawalRecipient(event.target.value)}>{withdrawalRecipientOptions.map((party) => <option key={party}>{party}</option>)}</select></label>
              <label>Votes received by {activeWithdrawalRecipient}<span className="election-night-slider-value">{num(withdrawalTransferPercent)}%</span><input type="range" min="0" max="100" step="1" value={withdrawalTransferPercent} onChange={(event) => setWithdrawalTransferPercent(Number(event.target.value))} /></label>
            </div>
            <p className="note">Explicit split: {num(withdrawalTransferPercent)}% transfers to {activeWithdrawalRecipient}; {num(100 - withdrawalTransferPercent)}% abstains. Percentages are apportioned to whole votes; the card applies this to the selected seat only.</p>
            {withdrawalResult?.error ? <p className="scenario-model-error" role="status">{withdrawalResult.error}</p> : <ElectionNightEffect title="Candidate withdrawal" beforeSeat={withdrawalSeat} afterSeat={withdrawalResult?.seat} before={withdrawalResult?.before} after={withdrawalResult?.after} parties={nightParties} />}
          </>}
        </fieldset>
        <fieldset className="paper election-night-card">
          <legend>Turnout shock — separate what-if</legend>
          <label className="election-night-toggle"><input type="checkbox" checked={turnoutEnabled} onChange={(event) => setTurnoutEnabled(event.target.checked)} /> Apply this independent scenario card</label>
          <p className="note">Add an explicit number of ballots in one Great Britain seat, with the new votes split only between two parties whose candidates stood there. This does not infer turnout behaviour and is not combined with the withdrawal or matched-transfer cards.</p>
          {turnoutEnabled && <>
            <div className="election-night-controls">
              <label>Constituency<select value={turnoutSeat?.id || ''} onChange={(event) => setTurnoutSeatId(event.target.value)}>{nightCardSeatOptions.map((seat) => <option key={seat.id} value={seat.id}>{seat.name} — {seat.region || seat.country}</option>)}</select></label>
              <label>Additional ballots<input type="number" min="1" max="5000" step="1" value={turnoutVotes} onChange={(event) => setTurnoutVotes(event.target.value === '' ? '' : Number(event.target.value))} /></label>
              <label>First eligible party<select value={activeTurnoutPartyA} onChange={(event) => setTurnoutPartyA(event.target.value)}>{turnoutParties.map((party) => <option key={party}>{party}</option>)}</select></label>
              <label>Second eligible party<select value={activeTurnoutPartyB} onChange={(event) => setTurnoutPartyB(event.target.value)}>{turnoutParties.filter((party) => party !== activeTurnoutPartyA).map((party) => <option key={party}>{party}</option>)}</select></label>
              <label className="election-night-composition">Share of new votes for {activeTurnoutPartyA}<span className="election-night-slider-value">{num(turnoutShareA)}%</span><input type="range" min="0" max="100" step="1" value={turnoutShareA} onChange={(event) => setTurnoutShareA(Number(event.target.value))} /></label>
            </div>
            <p className="note">New-vote composition: {activeTurnoutPartyA} {num(turnoutShareA)}% ({num(Math.round(Number(turnoutVotes || 0) * turnoutShareA / 100))} votes); {activeTurnoutPartyB} {num(100 - turnoutShareA)}% ({num(Number(turnoutVotes || 0) - Math.round(Number(turnoutVotes || 0) * turnoutShareA / 100))} votes). Totals add to the chosen number of ballots.</p>
            {turnoutResult?.error ? <p className="scenario-model-error" role="status">{turnoutResult.error}</p> : <ElectionNightEffect title="Turnout shock" beforeSeat={turnoutSeat} afterSeat={turnoutResult?.seat} before={turnoutResult?.before} after={turnoutResult?.after} parties={nightParties} />}
          </>}
        </fieldset>
        <fieldset className="paper election-night-card call-hold-card">
          <legend>Call or Hold — election desk round</legend>
          <p className="note"><strong>Hypothetical historical exercise, not a forecast.</strong> This seeded count samples ballots without replacement from the pinned declared 2024 candidate totals. The synthetic batches are not actual returns or the real count order. Great Britain only; Northern Ireland is excluded.</p>
          <div className="election-night-controls">
            <label>Great Britain constituency<select aria-label="Call or Hold constituency" value={callHoldSeat?.id || ''} onChange={(event) => {
              markCallHoldEdited();
              setCallHoldSeatId(event.target.value);
              setCallHoldStage(1);
              setCallHoldDecision(null);
              setCallHoldHeldStages([]);
            }}>
              {callHoldSeats.map((seat) => <option key={seat.id} value={seat.id}>{seat.name} - {seat.region || seat.country}</option>)}
            </select></label>
            <p className="note">Seeded round {num(callHoldRound)}. The release, constituency and round determine the same replayable sample.</p>
          </div>
          {callHoldResult.error ? <p className="scenario-model-error" role="status">{callHoldResult.error}</p> : <>
            <h4>Synthetic count stage {callHoldStage} of 3 — {num(callHoldResult.result.percent)}%</h4>
            <p className="note">{num(callHoldResult.result.countedVotes)} synthetic ballots counted; {num(callHoldResult.result.remainingVotes)} remain in this exercise. Current leader: <strong>{callHoldResult.result.leader.name} ({callHoldResult.result.leader.party})</strong>, ahead of {callHoldResult.result.runnerUp.name} by {num(callHoldResult.result.marginVotes)} counted votes.</p>
            <div className="compare-table-wrap"><table className="compare-table">
              <caption>Synthetic partial candidate counts for {callHoldSeat.name}; source candidate order breaks equal counts</caption>
              <thead><tr><th scope="col">Candidate</th><th scope="col">Party</th><th scope="col">Synthetic ballots</th></tr></thead>
              <tbody>{callHoldResult.result.candidates.map((candidate) => <tr key={candidate.id}>
                <th scope="row">{candidate.name}</th><td>{candidate.party}</td><td className="num">{num(candidate.sampledVotes)}</td>
              </tr>)}</tbody>
            </table></div>
            <p className="note">Remaining-vote margin: {callHoldResult.result.runnerUp.name} needs {num(callHoldResult.result.runnerUpToTie)} votes to tie, or {num(callHoldResult.result.runnerUpToPass)} to pass. {describeRemainingVoteMargin(callHoldResult.result)} This is a mathematical bound on the synthetic count, not a likelihood estimate.</p>
            {callHoldHeldStages.length > 0 && <p className="note">You held without calling after stage{callHoldHeldStages.length === 1 ? '' : 's'} {callHoldHeldStages.join(', ')}; those holds added no points.</p>}
            {callHoldDecision === 'call' && callHoldScore ? <div className="election-night-call" aria-live="polite">
              <h4>Call reviewed</h4>
              <p>{callHoldScore.message} You called {callHoldResult.result.leader.name} ({callHoldResult.result.leader.party}). The declared 2024 winner was {callHoldResult.declaredWinner.name} ({callHoldResult.declaredWinner.party}).</p>
            </div> : callHoldDecision === 'hold' ? <div className="election-night-call" aria-live="polite">
              <h4>Held at stage {callHoldStage}</h4>
              <p>No points were added or deducted. {callHoldStage < 3
                ? 'No winner is revealed yet; continue the synthetic count when you are ready.'
                : 'This was the final batch. The declared 2024 winner was ' + callHoldResult.declaredWinner.name + ' (' + callHoldResult.declaredWinner.party + ').'}</p>
              {callHoldStage < 3 && <button type="button" className="secondary-action" onClick={revealNextCallHoldStage}>Reveal next synthetic batch</button>}
            </div> : <div className="scenario-run-toolbar">
              <button type="button" className="primary-action" onClick={() => { markCallHoldEdited(); setCallHoldDecision('call'); }}>Call {callHoldResult.result.leader.name}</button>
              <button type="button" className="secondary-action" onClick={() => { markCallHoldEdited(); setCallHoldDecision('hold'); }}>Hold</button>
              {callHoldStage < 3 && <button type="button" className="secondary-action" onClick={revealNextCallHoldStage}>Reveal next synthetic batch</button>}
            </div>}
          </>}
          <button type="button" className="secondary-action" onClick={() => {
            markCallHoldEdited();
            const currentIndex = Math.max(0, callHoldSeats.findIndex((seat) => seat.id === callHoldSeat?.id));
            const nextSeat = callHoldSeats[(currentIndex + 1) % callHoldSeats.length];
            if (nextSeat) setCallHoldSeatId(nextSeat.id);
            setCallHoldRound((round) => Number(round) + 1);
            setCallHoldStage(1);
            setCallHoldDecision(null);
            setCallHoldHeldStages([]);
          }} disabled={!callHoldSeats.length}>Next seeded round</button>
          {callHoldTouched && <p className="note">This round's inputs and count stage are included in the replay link. Candidate counts are recalculated from the pinned release when the link opens.</p>}
        </fieldset>
    </section>}
    <details className="scenario-method paper">
      <summary>Method, boundaries and assumptions</summary>
        {method === NATIONAL_RAKE_SCENARIO_METHOD
          ? <p>national-rake-v1 alternately scales seat-level party shares to the requested vote-weighted totals while keeping each constituency’s valid-vote total fixed. Structural zeros follow the selected election’s declared candidate slate; a party can receive support only where it had a candidate. A maximum-flow feasibility check rejects targets that the ballot eligibility pattern cannot satisfy. Where a party had a candidate but received no baseline votes, calibration uses a one-vote seed; this is a numerical prior, not evidence of local support. Active country overrides are fitted to their country vectors and the remaining seats are fitted to the residual GB party targets. The exact zero-change case preserves declared winners, shares and margins.</p>
          : <p>additive uniform party percentage-point deltas from the selected geography’s 2024 party shares, applied only where that party had a declared candidate. A GB country override uses that country’s own 2024 shares. Within-seat shares are clipped at zero and rescaled to 100; same-party candidate shares retain their observed proportions; exact projected ties follow source candidate order. A zero-change vector exactly preserves the declared winners, winner shares and margins.</p>}
        <p>{geographyLabel}. Seats outside the selected scope remain at their 2024 result. GB, NI and UK can be explored separately; country-specific input vectors are manual assumptions.</p>
        <p>Neither method models new candidates, turnout, tactical voting, local campaigns, transfers, incumbency or uncertainty. Uniform-change results can differ from requested shares because party slates vary and seats are rescaled. Calibrated targets may be infeasible when a party lacks candidates in the required seats.</p>
        {scenario.assumptions?.map((assumption) => <p key={assumption}>{assumption}</p>)}
        <p>2024 results · {election?.sourceUrl ? <a href={election.sourceUrl} target="_blank" rel="noreferrer">{election.sourceName}</a> : '2024 constituency result data'}.</p>
      <p>Data release {dataReleaseId || 'unavailable'} · {dataReleaseHash?.slice(0, 12)}</p>
    </details>
  </div>;
}
