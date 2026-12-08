export const CALL_HOLD_FORMAT = 'call-hold-v1';
export const CALL_HOLD_MODEL_VERSION = 'synthetic-partial-count-v1';
export const CALL_HOLD_STAGES = [25, 50, 75];

function hashSeed(value) {
  let hash = 2166136261;
  for (const character of String(value)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0 || 1;
}

function seededRandom(seedText) {
  let state = hashSeed(seedText);
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function eligibleSeat(seat) {
  if (!seat?.id || !seat?.name || seat.country === 'Northern Ireland' || seat.countryCode === 'NI') return false;
  const validVotes = Number(seat.validVotes);
  const candidates = Array.isArray(seat.candidates) ? seat.candidates : [];
  if (!candidates.length || candidates.some((candidate) => !Number.isSafeInteger(candidate.votes) || candidate.votes < 0)) return false;
  const positive = candidates.filter((candidate) => candidate.votes > 0);
  return Number.isSafeInteger(validVotes) && validVotes > 0 && positive.length > 1
    && positive.reduce((sum, candidate) => sum + candidate.votes, 0) === validVotes;
}

function candidateId(candidate, index) {
  return `candidate:${index}:${String(candidate.name || candidate.party || 'Candidate')}`;
}

export function isCallHoldEligibleSeat(seat) {
  return eligibleSeat(seat);
}

export function callHoldSeatOptions(seats = []) {
  return seats.filter(eligibleSeat).slice().sort((a, b) => a.name.localeCompare(b.name, 'en-GB'));
}

export function calculateCallHoldRound({ seat, releaseId, releaseHash, round = 1, stage = 1 }) {
  if (!eligibleSeat(seat)) return { error: 'Choose a Great Britain constituency with a complete declared candidate vote total.' };
  if (!releaseId || !releaseHash || !Number.isSafeInteger(Number(round)) || Number(round) < 1
    || !Number.isInteger(Number(stage)) || Number(stage) < 1 || Number(stage) > CALL_HOLD_STAGES.length) {
    return { error: 'The round needs a pinned results release, a positive round number and a valid count stage.' };
  }

  const validVotes = Number(seat.validVotes);
  const candidates = seat.candidates.map((candidate, index) => ({ candidate, index }))
    .filter(({ candidate }) => Number(candidate.votes) > 0).map(({ candidate, index }) => ({
    id: candidateId(candidate, index),
    name: String(candidate.name || candidate.party || 'Candidate'),
    party: String(candidate.partyGroup || candidate.party || 'Independent'),
    declaredVotes: Number(candidate.votes),
    sampledVotes: 0,
  }));
  const random = seededRandom(`${CALL_HOLD_MODEL_VERSION}|${releaseId}|${releaseHash}|${seat.id}|${Number(round)}`);
  const remainingByCandidate = candidates.map((candidate) => candidate.declaredVotes);
  const stageTotals = CALL_HOLD_STAGES.map((percent) => Math.floor(validVotes * percent / 100));
  let drawn = 0;
  let remainingTotal = validVotes;
  const stages = [];
  for (let ballot = 0; ballot < stageTotals[stageTotals.length - 1]; ballot += 1) {
    let pick = Math.floor(random() * remainingTotal);
    let selected = 0;
    while (pick >= remainingByCandidate[selected] && selected < remainingByCandidate.length - 1) {
      pick -= remainingByCandidate[selected];
      selected += 1;
    }
    remainingByCandidate[selected] -= 1;
    candidates[selected].sampledVotes += 1;
    remainingTotal -= 1;
    drawn += 1;
    if (stageTotals.includes(drawn)) {
      const current = candidates.map((candidate) => ({ ...candidate }))
        .sort((a, b) => b.sampledVotes - a.sampledVotes || Number(a.id.split(':')[1]) - Number(b.id.split(':')[1]));
      stages.push({
        percent: CALL_HOLD_STAGES[stageTotals.indexOf(drawn)],
        countedVotes: drawn,
        remainingVotes: validVotes - drawn,
        candidates: current,
        leader: current[0],
        runnerUp: current[1],
        marginVotes: current[0].sampledVotes - current[1].sampledVotes,
        runnerUpToTie: current[0].sampledVotes - current[1].sampledVotes,
        runnerUpToPass: current[0].sampledVotes - current[1].sampledVotes + 1,
        runnerUpWinsTie: Number(current[1].id.split(':')[1]) < Number(current[0].id.split(':')[1]),
      });
    }
  }
  const declaredWinnerIndex = seat.candidates.findIndex((candidate) => Number(candidate.votes) === Math.max(...seat.candidates.map((row) => Number(row.votes))));
  const declaredWinner = seat.candidates[declaredWinnerIndex];
  const currentStage = stages[Number(stage) - 1];
  return {
    modelVersion: CALL_HOLD_MODEL_VERSION,
    releaseId,
    releaseHash,
    seatId: String(seat.id),
    seatName: String(seat.name),
    validVotes,
    stage: Number(stage),
    totalStages: stages.length,
    result: currentStage,
    declaredWinner: {
      id: candidateId(declaredWinner, declaredWinnerIndex),
      name: String(declaredWinner.name || declaredWinner.party || 'Candidate'),
      party: String(declaredWinner.partyGroup || declaredWinner.party || 'Independent'),
    },
  };
}

export function describeRemainingVoteMargin(result) {
  if (!result?.leader || !result?.runnerUp) return 'There is not enough declared candidate data to explain the remaining-vote margin.';
  if (result.runnerUpToTie > result.remainingVotes) {
    return `Even if all ${result.remainingVotes.toLocaleString('en-GB')} remaining ballots went to ${result.runnerUp.name}, they would still trail; a tie or pass is not reachable in this synthetic count.`;
  }
  if (result.runnerUpToPass > result.remainingVotes) {
    return result.runnerUpWinsTie
      ? `A tie remains reachable if all remaining ballots went to ${result.runnerUp.name}. Source candidate order would award that tie to ${result.runnerUp.name}; the counted margin does not rule out a different winner.`
      : `A tie remains reachable if all remaining ballots went to ${result.runnerUp.name}. Source candidate order would award it to ${result.leader.name}, but the counted margin alone does not label the round safe.`;
  }
  return `The runner-up can tie or pass within the remaining ballots, so the lead could still change. This is a bound on the synthetic count, not a likelihood estimate.`;
}

export function scoreCallHoldDecision(decision, calledCandidateId, declaredWinnerId, stage) {
  if (decision === 'hold') return { points: 0, correct: null, message: 'You held the call. No points were added or deducted.' };
  if (decision !== 'call' || !calledCandidateId || !declaredWinnerId) {
    return { points: 0, correct: null, message: 'Choose Call or Hold to finish the round.' };
  }
  if (calledCandidateId === declaredWinnerId) {
    const points = Math.max(1, 4 - Number(stage));
    return { points, correct: true, message: `Correct early call: +${points} desk points.` };
  }
  return { points: -3, correct: false, message: 'Incorrect call: −3 desk points.' };
}
