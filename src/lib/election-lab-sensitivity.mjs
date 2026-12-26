import { canonicalPartyName } from './parties.mjs';
import { SCENARIO_METHOD_VERSION, adjustedTargetShare, candidateTargetShare, simulateUniformSwing } from './scenario.js';
import { RESEARCH_METHODS } from './research-methods.mjs';

export const ELECTION_LAB_SENSITIVITY_VERSION = RESEARCH_METHODS.electionLabSensitivity;
export const ELECTION_LAB_SENSITIVITY_TOLERANCE = 1e-8;
export const ELECTION_LAB_SENSITIVITY_ASSUMPTIONS = [
  'The published 2024 candidate slate, constituency boundaries, and valid-vote weights stay fixed.',
  'The existing declared-slate uniform share-shift method applies the target-party change where that party has a named candidate; absent candidates retain baseline shares.',
  'Target shares are clipped between zero and one; other declared candidate shares are rescaled proportionally.',
  'Run A uses one uniform requested swing across the selected scope; its realized aggregate may differ because of eligibility and clipping.',
  'Run B applies the focus multiplier in one region and calibrates a single uniform swing elsewhere to match Run A actual valid-vote-weighted target share when feasible.',
  'A Great Britain scope excludes Northern Ireland; a Northern Ireland scope contains only the 18 Northern Ireland seats.',
  'Margins are candidate-level share differences. The model does not round fractional scenario shares into predicted vote counts or forecast results.',
];

function scopeSeats(seats, scope) {
  if (scope === 'NI') return seats.filter((seat) => seat.country === 'Northern Ireland' || seat.countryCode === 'NI');
  return seats.filter((seat) => seat.country !== 'Northern Ireland' && seat.countryCode !== 'NI');
}

function seatRegion(seat) {
  if (seat.country === 'Northern Ireland' || seat.countryCode === 'NI') return 'Northern Ireland';
  if (seat.region === 'Eastern') return 'East of England';
  return seat.region || seat.country || 'Unspecified';
}

function rowsOf(seat) {
  return Array.isArray(seat.candidates) ? seat.candidates : (seat.partyTotals || []);
}

function totalVotes(seat) {
  return rowsOf(seat).reduce((sum, row) => sum + (Number.isFinite(row.votes) && row.votes > 0 ? row.votes : 0), 0);
}

function partyOf(row) {
  return canonicalPartyName(row.partyGroup || row.party || row.partyOfficial || 'Unspecified');
}

function targetShare(seat, party, simulated = null) {
  const candidates = simulated?.simulatedCandidates;
  if (Array.isArray(candidates) && candidates.length) {
    return candidates.reduce((sum, row) => sum + (row.party === party ? row.share : 0), 0);
  }
  const rows = rowsOf(seat);
  const total = totalVotes(seat);
  if (!total) return 0;
  return rows.reduce((sum, row) => sum + (partyOf(row) === party ? row.votes : 0), 0) / total;
}

function weightedPartyShare(seats, party, simulatedSeats = null) {
  let weightedVotes = 0;
  let electorate = 0;
  seats.forEach((seat) => {
    const weight = seat.validVotes;
    if (!Number.isFinite(weight) || weight < 0) throw new Error(`Valid votes are missing for ${seat.name || seat.id}.`);
    const simulated = simulatedSeats?.get(seat.id) || null;
    weightedVotes += weight * targetShare(seat, party, simulated);
    electorate += weight;
  });
  if (electorate <= 0) throw new Error('The selected geography has no recorded valid votes.');
  return weightedVotes / electorate;
}

function simulate(seats, party, swingPoints) {
  return new Map(simulateUniformSwing(seats, party, swingPoints).map((seat) => [seat.id, seat]));
}

// Only the weighted share of the target party changes the calibration. Prepare
// declared contenders once instead of rebuilding and sorting every candidate
// in every constituency on each of the 60 bisection steps.
function prepareTargetAggregate(seats, party) {
  const inputs = simulateUniformSwing(seats, party, 0).map((seat) => {
    const weight = seat.validVotes;
    if (!Number.isFinite(weight) || weight < 0) throw new Error('Missing valid votes for ' + seat.name);
    const candidates = seat.simulatedCandidates;
    const fixed = targetShare(seat, party, seat);
    if (!seat.scenarioTargetEligible || !candidates?.length) return { weight, fixed };
    const eligible = candidates.filter((row) => row.party === party);
    const votes = eligible.reduce((sum, row) => sum + row.votes, 0);
    const total = candidates.reduce((sum, row) => sum + row.votes, 0);
    return { weight, eligible, votes, baseline: votes / total };
  });
  const totalWeight = inputs.reduce((sum, row) => sum + row.weight, 0);
  return (points) => {
    const delta = points / 100;
    let total = 0;
    for (const { weight, fixed, eligible, votes, baseline } of inputs) {
      if (!eligible) {
        total += weight * fixed;
        continue;
      }
      const share = adjustedTargetShare(baseline, true, delta);
      let projected = 0;
      for (const row of eligible) projected += candidateTargetShare(share, row.votes, votes, eligible.length);
      total += weight * projected;
    }
    return total / totalWeight;
  };
}

function calibrateOutsideSwing(outsideSeats, party, targetAggregate) {
  if (!outsideSeats.length || !outsideSeats.some((seat) => seat.validVotes > 0)) {
    return { swingPoints: null, achievable: false, achievedAggregate: null };
  }
  const aggregateAt = prepareTargetAggregate(outsideSeats, party);
  const lowValue = aggregateAt(-100);
  const highValue = aggregateAt(100);
  if (targetAggregate <= lowValue) return { swingPoints: -100, achievable: targetAggregate === lowValue, achievedAggregate: lowValue };
  if (targetAggregate >= highValue) return { swingPoints: 100, achievable: targetAggregate === highValue, achievedAggregate: highValue };

  let low = -100;
  let high = 100;
  for (let index = 0; index < 60; index += 1) {
    const middle = (low + high) / 2;
    if (aggregateAt(middle) < targetAggregate) low = middle;
    else high = middle;
  }
  const swingPoints = (low + high) / 2;
  return {
    swingPoints,
    achievable: true,
    achievedAggregate: aggregateAt(swingPoints),
  };
}

function rankedBaseline(seat) {
  return rowsOf(seat).map((row, index) => ({
    party: partyOf(row),
    candidate: row.name || null,
    votes: row.votes,
    share: totalVotes(seat) ? row.votes / totalVotes(seat) : 0,
    index,
  })).sort((a, b) => b.votes - a.votes || a.index - b.index);
}

function rankedScenario(seat) {
  return (seat.simulatedCandidates || []).map((row, index) => ({
    party: row.party,
    candidate: row.name || null,
    votes: row.share * totalVotes(seat),
    share: row.share,
    index: row.sourceIndex ?? index,
  })).sort((a, b) => b.share - a.share || a.index - b.index);
}

function marginPair(ranked, validVotes) {
  const winner = ranked[0] || null;
  const runnerUp = ranked[1] || null;
  const share = Math.max(0, (winner?.share || 0) - (runnerUp?.share || 0));
  return {
    winner: winner?.party || 'Unknown',
    winnerCandidate: winner?.candidate || '',
    runnerUp: runnerUp?.party || 'Unknown',
    marginVotes: Math.round(share * validVotes),
    marginPoints: share * 100,
  };
}

function divergenceReason(row, config, outsideSwingPoints) {
  if (!row.targetEligible) return `${config.party} has no declared candidate here; the model retains the baseline result.`;
  if (row.a.winner !== row.b.winner) {
    return `The focused ${config.focusRegion} swing and its ${outsideSwingPoints.toFixed(1)} pp balancing swing elsewhere produce different winners.`;
  }
  if (row.aFlip !== row.bFlip) return `Only run ${row.aFlip ? 'A' : 'B'} crosses this constituency's candidate margin.`;
  if (Math.abs(row.a.marginPoints - row.b.marginPoints) >= 0.01) return `Both runs keep the same winner; the focused redistribution changes the margin.`;
  return 'Both runs keep the same winner and nearly the same margin.';
}

/**
 * Compare an equal national swing with a concentrated regional swing. Run B's
 * off-focus swing is calibrated against the vote-weighted target-party share
 * actually produced by Run A, including local eligibility and share clipping.
 */
export function runElectionLabSensitivity(seats, input = {}) {
  if (!Array.isArray(seats) || seats.length === 0) throw new Error('Declared 2024 results are required.');
  const scope = input.scope === 'NI' ? 'NI' : 'GB';
  const party = canonicalPartyName(input.party || 'Labour');
  const nationalSwingPoints = Number.isFinite(Number(input.nationalSwingPoints)) ? Number(input.nationalSwingPoints) : 4;
  const focusMultiplier = Math.max(1, Math.min(4, Number(input.focusMultiplier) || 2));
  const scopedSeats = scopeSeats(seats, scope);
  if (!scopedSeats.length) throw new Error(`No declared seats are available in ${scope}.`);
  const availableRegions = [...new Set(scopedSeats.map(seatRegion))].sort((a, b) => a.localeCompare(b, 'en-GB'));
  const focusRegion = availableRegions.includes(input.focusRegion)
    ? input.focusRegion
    : (scope === 'NI' ? 'Northern Ireland' : 'Yorkshire and The Humber');
  const focusSeats = scopedSeats.filter((seat) => seatRegion(seat) === focusRegion);
  const outsideSeats = scopedSeats.filter((seat) => seatRegion(seat) !== focusRegion);
  const runA = simulate(scopedSeats, party, nationalSwingPoints);
  const targetAggregate = weightedPartyShare(scopedSeats, party, runA);

  let outsideSwingPoints;
  let runB;
  if (!outsideSeats.length) {
    outsideSwingPoints = null;
    runB = runA;
  } else {
    const focusSwingPoints = nationalSwingPoints * focusMultiplier;
    const focusRun = simulate(focusSeats, party, focusSwingPoints);
    const totalWeight = scopedSeats.reduce((sum, seat) => sum + seat.validVotes, 0);
    const focusWeight = focusSeats.reduce((sum, seat) => sum + seat.validVotes, 0);
    const outsideWeight = outsideSeats.reduce((sum, seat) => sum + seat.validVotes, 0);
    const focusAggregate = weightedPartyShare(focusSeats, party, focusRun);
    const outsideTarget = (targetAggregate * totalWeight - focusAggregate * focusWeight) / outsideWeight;
    const calibration = calibrateOutsideSwing(outsideSeats, party, outsideTarget);
    outsideSwingPoints = calibration.swingPoints;
    const outsideRun = simulate(outsideSeats, party, outsideSwingPoints);
    runB = new Map([...focusRun, ...outsideRun]);
  }

  const baselineAggregate = weightedPartyShare(scopedSeats, party);
  const achievedA = weightedPartyShare(scopedSeats, party, runA);
  const achievedB = weightedPartyShare(scopedSeats, party, runB);
  const aggregateDifference = achievedB - achievedA;
  const rows = scopedSeats.map((seat) => {
    const aSeat = runA.get(seat.id);
    const bSeat = runB.get(seat.id);
    const before = marginPair(rankedBaseline(seat), seat.validVotes);
    before.winner = canonicalPartyName(seat.partyGroup || seat.party);
    before.winnerCandidate = seat.member || before.winnerCandidate;
    const a = marginPair(rankedScenario(aSeat), seat.validVotes);
    const b = marginPair(rankedScenario(bSeat), seat.validVotes);
    const targetEligible = aSeat?.scenarioTargetEligible === true;
    const row = {
      id: seat.id,
      name: seat.name,
      region: seatRegion(seat),
      validVotes: seat.validVotes,
      targetEligible,
      baselineTargetShare: targetShare(seat, party),
      runATargetShare: targetShare(seat, party, aSeat),
      runBTargetShare: targetShare(seat, party, bSeat),
      before,
      a,
      b,
      aFlip: before.winner !== a.winner,
      bFlip: before.winner !== b.winner,
    };
    row.reason = divergenceReason(row, { party, focusRegion }, outsideSwingPoints ?? 0);
    return row;
  });

  return {
    modelVersion: ELECTION_LAB_SENSITIVITY_VERSION,
    methodVersion: SCENARIO_METHOD_VERSION,
    scope,
    scopeLabel: scope === 'NI' ? 'Northern Ireland (18 seats)' : 'Great Britain (632 seats; Northern Ireland excluded)',
    party,
    nationalSwingPoints,
    focusRegion,
    focusMultiplier,
    focusSwingPoints: outsideSeats.length ? nationalSwingPoints * focusMultiplier : nationalSwingPoints,
    outsideSwingPoints,
    baselineTargetShare: baselineAggregate,
    runATargetShare: achievedA,
    runBTargetShare: achievedB,
    aggregateDifference,
    aggregateMatches: Math.abs(aggregateDifference) <= ELECTION_LAB_SENSITIVITY_TOLERANCE,
    rows,
    runA,
    runB,
    availableRegions,
    seatCount: scopedSeats.length,
  };
}

export function pinSensitivityRuns(result, releaseId, baseModelVersion) {
  return {
    releaseId,
    baseModelVersion,
    modelVersion: result.modelVersion,
    assumptionSetId: 'declared-slate-uniform-party-share-shift-v1',
    methodVersion: result.methodVersion,
    assumptions: ELECTION_LAB_SENSITIVITY_ASSUMPTIONS,
    scope: result.scope,
    party: result.party,
    nationalSwingPoints: result.nationalSwingPoints,
    focusRegion: result.focusRegion,
    focusMultiplier: result.focusMultiplier,
    baselineTargetShare: result.baselineTargetShare,
    runATargetShare: result.runATargetShare,
    runBTargetShare: result.runBTargetShare,
    aggregateDifference: result.aggregateDifference,
    runs: {
      A: { methodVersion: result.methodVersion, scope: result.scope, party: result.party, swingPoints: result.nationalSwingPoints },
      B: {
        methodVersion: result.methodVersion,
        scope: result.scope,
        party: result.party,
        focusRegion: result.focusRegion,
        focusSwingPoints: result.focusSwingPoints,
        outsideSwingPoints: result.outsideSwingPoints,
        aggregateTargetShare: result.runATargetShare,
      },
    },
  };
}
