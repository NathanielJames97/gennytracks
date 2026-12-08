import { describe, expect, test } from 'vitest';
import {
  CALL_HOLD_MODEL_VERSION, calculateCallHoldRound, callHoldSeatOptions, describeRemainingVoteMargin,
  isCallHoldEligibleSeat, scoreCallHoldDecision,
} from './call-hold-game';

const seat = {
  id: 'E14000001', name: 'Example Central', country: 'England', validVotes: 100,
  candidates: [
    { name: 'Alex Winner', partyGroup: 'Labour', votes: 56 },
    { name: 'Blair Runner-up', partyGroup: 'Conservative', votes: 39 },
    { name: 'Casey Independent', partyGroup: 'Independent', votes: 5 },
  ],
};
const pin = { releaseId: 'gtr-test-2024', releaseHash: 'a'.repeat(64) };

describe('seeded Call or Hold historical sandbox', () => {
  test('creates deterministic, nested synthetic batches without changing the declared total', () => {
    const first = calculateCallHoldRound({ seat, ...pin, round: 2, stage: 1 });
    const replay = calculateCallHoldRound({ seat, ...pin, round: 2, stage: 1 });
    const later = calculateCallHoldRound({ seat, ...pin, round: 2, stage: 2 });
    expect(first.modelVersion).toBe(CALL_HOLD_MODEL_VERSION);
    expect(first.result).toEqual(replay.result);
    expect(first.result.countedVotes).toBe(25);
    expect(later.result.countedVotes).toBe(50);
    const firstById = new Map(first.result.candidates.map((row) => [row.id, row.sampledVotes]));
    expect(later.result.candidates.every((row) => row.sampledVotes >= firstById.get(row.id))).toBe(true);
    expect(later.result.candidates.reduce((sum, row) => sum + row.sampledVotes, 0)).toBe(50);
    expect(later.result.candidates.every((row) => row.sampledVotes <= row.declaredVotes)).toBe(true);
    expect(later.result.remainingVotes).toBe(50);
    expect(later.result.runnerUpToPass).toBe(later.result.marginVotes + 1);
    expect(later.declaredWinner.party).toBe('Labour');
    expect(calculateCallHoldRound({ seat, ...pin, round: 3, stage: 1 }).result)
      .not.toEqual(first.result);
  });

  test('requires a complete declared GB result and excludes Northern Ireland', () => {
    expect(isCallHoldEligibleSeat(seat)).toBe(true);
    expect(isCallHoldEligibleSeat({ ...seat, country: 'Northern Ireland' })).toBe(false);
    expect(isCallHoldEligibleSeat({ ...seat, validVotes: 99 })).toBe(false);
    expect(isCallHoldEligibleSeat({ ...seat, candidates: [...seat.candidates.slice(0, 2), { ...seat.candidates[2], votes: null }] })).toBe(false);
    expect(callHoldSeatOptions([seat, { ...seat, id: 'N09000001', country: 'Northern Ireland' }]))
      .toEqual([seat]);
    expect(calculateCallHoldRound({ seat: { ...seat, validVotes: 99 }, ...pin }).error).toMatch(/complete declared/);
  });

  test('rewards correct earlier calls, penalizes incorrect calls and leaves Hold neutral', () => {
    const correctEarly = scoreCallHoldDecision('call', 'winner', 'winner', 1);
    const correctLate = scoreCallHoldDecision('call', 'winner', 'winner', 3);
    expect(correctEarly).toMatchObject({ points: 3, correct: true });
    expect(correctLate).toMatchObject({ points: 1, correct: true });
    expect(scoreCallHoldDecision('call', 'loser', 'winner', 2)).toMatchObject({ points: -3, correct: false });
    expect(scoreCallHoldDecision('hold', '', 'winner', 1)).toMatchObject({ points: 0, correct: null });
  });

  test('explains a reachable tie without calling the margin safe', () => {
    const explanation = describeRemainingVoteMargin({
      leader: { name: 'Later-order candidate' },
      runnerUp: { name: 'Earlier-order candidate' },
      runnerUpToTie: 25,
      runnerUpToPass: 26,
      remainingVotes: 25,
      runnerUpWinsTie: true,
    });
    expect(explanation).toContain('A tie remains reachable');
    expect(explanation).toContain('would award that tie to Earlier-order candidate');
    expect(explanation).not.toMatch(/mathematically safe|cannot be caught/i);
  });
});
