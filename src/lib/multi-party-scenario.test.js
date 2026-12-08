import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  calculateBaselineShares, calculateScenarioSeatCounts, calculateScenarioShares,
  applyCandidateWithdrawal, applySeatDonorTransfer, applyTurnoutShock,
  isCompleteShareVector, NATIONAL_RAKE_SCENARIO_METHOD,
  PARTY_SCENARIO_METHOD, SEAT_DONOR_TRANSFER_METHOD, simulatePartyShareScenario,
} from './multi-party-scenario';

const rows = [
  { id: 'gb-1', name: 'GB One', country: 'England', partyGroup: 'Labour', validVotes: 100, winnerVotes: 60, winnerShare: 0.6, majority: 20, majorityShare: 0.2, member: 'Lab candidate', candidates: [
    { name: 'Lab candidate', party: 'Labour', partyGroup: 'Labour', votes: 60 },
    { name: 'Con candidate', party: 'Conservative', partyGroup: 'Conservative', votes: 40 },
  ] },
  { id: 'gb-2', name: 'GB Two', country: 'Scotland', partyGroup: 'Conservative', validVotes: 900, winnerVotes: 900, winnerShare: 1, majority: 900, member: 'Con candidate', candidates: [
    { name: 'Con candidate', party: 'Conservative', partyGroup: 'Conservative', votes: 900 },
    { name: 'Green candidate', party: 'Green', partyGroup: 'Green', votes: 0 },
  ] },
  { id: 'ni-1', name: 'NI One', country: 'Northern Ireland', partyGroup: 'Independent', validVotes: 100, winnerVotes: 70, winnerShare: 0.7, majority: 40, member: 'Independent A', candidates: [
    { name: 'Independent A', party: 'Independent', partyGroup: 'Independent', votes: 60 },
    { name: 'Independent B', party: 'Independent', partyGroup: 'Independent', votes: 10 },
    { name: 'Lab candidate', party: 'Labour', partyGroup: 'Labour', votes: 30 },
  ] },
];

describe('multi-party scenario calculations', () => {
  test('baseline shares are weighted by valid votes and keep NI outside a GB total', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    expect(baseline.includedSeats).toBe(2);
    expect(baseline.excludedSeats).toBe(1);
    expect(baseline.shares.Labour).toBeCloseTo(6);
    expect(baseline.shares.Conservative).toBeCloseTo(94);
    expect(Object.values(baseline.shares).reduce((sum, value) => sum + value, 0)).toBeCloseTo(100);
  });

  test('a zero change preserves every declared winner, vote share and margin', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const result = simulatePartyShareScenario(rows, { requestedShares: baseline.shares, baselineShares: baseline });
    expect(result.map((seat) => [seat.partyGroup, seat.winnerShare, seat.majority]))
      .toEqual(rows.map((seat) => [seat.partyGroup, seat.winnerShare, seat.majority]));
    expect(result[2].scenarioHeldAtBaseline).toBe(true);
    expect(result[0].scenarioIsBaseline).toBe(true);
  });

  test('no hypothetical local candidates are added and same-party candidate identities remain separate', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const requested = { Labour: 10, Conservative: 80, Green: 10 };
    const result = simulatePartyShareScenario(rows, { requestedShares: requested, baselineShares: baseline });
    expect(result[0].simulatedCandidates).toHaveLength(2);
    expect(result[0].simulatedCandidates.map((candidate) => candidate.name).sort()).toEqual(['Con candidate', 'Lab candidate']);
    expect(result[2].simulatedCandidates.filter((candidate) => candidate.party === 'Independent')).toHaveLength(2);
    expect(result.every((seat) => Math.abs(seat.simulatedCandidates.reduce((sum, candidate) => sum + candidate.share, 0) - 1) < 1e-10)).toBe(true);
  });

  test('achieved national shares weight each seat by its valid vote count', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const result = simulatePartyShareScenario(rows, { requestedShares: baseline.shares, baselineShares: baseline });
    const achieved = calculateScenarioShares(result, { geography: 'GB' });
    expect(achieved.shares.Labour).toBeCloseTo(6);
    expect(achieved.shares.Conservative).toBeCloseTo(94);
    expect(achieved.includedSeats).toBe(2);
  });

  test('GB party seat totals exclude Northern Ireland and count projected winners', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const result = simulatePartyShareScenario(rows, { requestedShares: baseline.shares, baselineShares: baseline });
    expect(calculateScenarioSeatCounts(result, { geography: 'GB' })).toEqual({ Conservative: 1, Labour: 1 });
  });

  test('seat comparisons retain declared party counts after projected winners change', () => {
    const projection = simulatePartyShareScenario(rows.slice(0, 2), {
      baselineShares: { shares: { Labour: 70, Conservative: 30, Green: 0 } },
      requestedShares: { Labour: 0, Conservative: 100, Green: 0 },
    });
    expect(projection[0].projectedParty).toBe('Conservative');
    expect(projection[0].partyGroup).toBe('Conservative');
    expect(calculateScenarioSeatCounts(projection, { geography: 'GB', projected: false }))
      .toEqual({ Conservative: 1, Labour: 1 });
    expect(calculateScenarioSeatCounts(projection, { geography: 'GB' }))
      .toEqual({ Conservative: 2 });
  });

  test('share-vector validation rejects missing or blank categories', () => {
    expect(isCompleteShareVector({ Labour: 60, Conservative: 40 }, ['Labour', 'Conservative'])).toBe(true);
    expect(isCompleteShareVector({ Labour: 60, Conservative: '' }, ['Labour', 'Conservative'])).toBe(false);
    expect(isCompleteShareVector({ Labour: 60 }, ['Labour', 'Conservative'])).toBe(false);
  });

  test.skipIf(!existsSync('public/data/elections/2024.json'))('2024 zero-change scenario preserves all 650 declared winners and margins', () => {
    const bundle = JSON.parse(readFileSync('public/data/elections/2024.json', 'utf8'));
    const seats = bundle.results || bundle;
    const baseline = calculateBaselineShares(seats, { geography: 'GB' });
    for (const method of ['uniform-party-delta-v1', NATIONAL_RAKE_SCENARIO_METHOD]) {
      const result = simulatePartyShareScenario(seats, { requestedShares: baseline.shares, baselineShares: baseline, method });
      expect(result).toHaveLength(650);
      expect(result.map((seat) => [seat.partyGroup, seat.winnerShare, seat.majority]))
        .toEqual(seats.map((seat) => [seat.partyGroup, seat.winnerShare, seat.majority]));
    }
    expect(baseline.includedSeats).toBe(632);
    expect(baseline.excludedSeats).toBe(18);
  });
  test('NI, GB and UK scenarios use separate vote baselines and seat denominators', () => {
    const gb = calculateBaselineShares(rows, { geography: 'GB' });
    const ni = calculateBaselineShares(rows, { geography: 'NI' });
    const uk = calculateBaselineShares(rows, { geography: 'UK' });
    expect(gb.includedSeats).toBe(2);
    expect(ni.includedSeats).toBe(1);
    expect(uk.includedSeats).toBe(3);
    const niScenario = simulatePartyShareScenario(rows, {
      requestedShares: ni.shares, baselineShares: ni, geography: 'NI',
    });
    expect(niScenario[2].scenarioIsBaseline).toBe(true);
    expect(niScenario.slice(0, 2).every((seat) => seat.scenarioHeldAtBaseline)).toBe(true);
    expect(calculateScenarioSeatCounts(niScenario, { geography: 'NI' })).toEqual({ Independent: 1 });
  });

  test('a manual country override uses that country baseline and changes only its seats', () => {
    const gb = calculateBaselineShares(rows, { geography: 'GB' });
    const rawEngland = calculateBaselineShares(rows, { geography: 'GB', region: 'England' });
    const england = {
      ...rawEngland,
      shares: Object.fromEntries(Object.keys(gb.shares).map((party) => [party, rawEngland.shares[party] || 0])),
    };
    const requestedEngland = { Labour: 40, Conservative: 60, Green: 0 };
    const result = simulatePartyShareScenario(rows, {
      requestedShares: gb.shares,
      baselineShares: gb,
      geography: 'GB',
      regionalShares: { England: requestedEngland },
      regionalBaselineShares: { England: england },
    });
    expect(result[0].projectedParty).toBe('Conservative');
    expect(result[0].scenarioRegion).toBe('England');
    expect(result[1].projectedParty).toBe('Conservative');
    expect(result[1].scenarioRegion).toBe(null);
  });

  test('calibrated allocation exactly matches feasible national shares and keeps seat vote totals fixed', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const requestedShares = { Labour: 10, Conservative: 90, Green: 0 };
    const result = simulatePartyShareScenario(rows, {
      baselineShares: baseline,
      requestedShares,
      method: NATIONAL_RAKE_SCENARIO_METHOD,
    });
    const achieved = calculateScenarioShares(result, { geography: 'GB' });
    expect(Math.abs(achieved.shares.Labour - requestedShares.Labour)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(achieved.shares.Conservative - requestedShares.Conservative)).toBeLessThanOrEqual(0.01);
    expect(achieved.shares.Labour).toBeCloseTo(10, 1);
    expect(achieved.shares.Conservative).toBeCloseTo(90, 1);
    expect(achieved.shares.Green || 0).toBeCloseTo(0, 7);
    expect(result.slice(0, 2).map((seat) => seat.simulatedCandidates.reduce((sum, row) => sum + row.share, 0)))
      .toEqual([1, 1]);
    expect(result[0].scenarioMethodVersion).toBe(NATIONAL_RAKE_SCENARIO_METHOD);
  });

  test('calibrated allocation rejects targets that the declared candidate slate cannot meet', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    expect(() => simulatePartyShareScenario(rows, {
      baselineShares: baseline,
      requestedShares: { Labour: 11, Conservative: 89, Green: 0 },
      method: NATIONAL_RAKE_SCENARIO_METHOD,
    })).toThrow(/eligibility shortfall/);
  });

  test('calibrated country overrides and Great Britain targets reconcile to exact totals', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const england = calculateBaselineShares(rows, { geography: 'GB', region: 'England' });
    const paddedEngland = {
      ...england,
      shares: Object.fromEntries(Object.keys(baseline.shares).map((party) => [party, england.shares[party] || 0])),
    };
    const result = simulatePartyShareScenario(rows, {
      baselineShares: baseline,
      requestedShares: { Labour: 4, Conservative: 96, Green: 0 },
      regionalShares: { England: { Labour: 40, Conservative: 60, Green: 0 } },
      regionalBaselineShares: { England: paddedEngland },
      method: NATIONAL_RAKE_SCENARIO_METHOD,
    });
    const achieved = calculateScenarioShares(result, { geography: 'GB' });
    expect(achieved.shares.Labour).toBeCloseTo(4, 7);
    expect(achieved.shares.Conservative).toBeCloseTo(96, 7);
    expect(result[0].simulatedPartyShares.Labour).toBeCloseTo(0.4, 7);
    expect(result[1].simulatedPartyShares.Conservative).toBeCloseTo(1, 7);
  });

  test('a local donor transfer conserves the seat share, reports rounded modelled votes and allows the winner to flip', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const result = simulatePartyShareScenario(rows, {
      baselineShares: baseline,
      requestedShares: baseline.shares,
      geography: 'GB',
      seatOverrides: { 'gb-1': { method: SEAT_DONOR_TRANSFER_METHOD, sourceParty: 'Labour', destinationParty: 'Conservative', points: 11 } },
    });
    const seat = result[0];
    expect(seat.projectedParty).toBe('Conservative');
    expect(seat.scenarioWinnerChanged).toBe(true);
    expect(seat.scenarioSeatOverride.points).toBe(11);
    expect(seat.simulatedCandidates.map((row) => row.share).reduce((sum, value) => sum + value, 0)).toBeCloseTo(1);
    expect(seat.simulatedCandidates.reduce((sum, row) => sum + row.scenarioVotes, 0)).toBe(100);
    expect(seat.majority).toBe(2);
    const achieved = calculateScenarioShares(result, { geography: 'GB' });
    expect(achieved.shares.Labour).toBeCloseTo(4.9, 1);
  });

  test('local tie follows declared candidate order and sub-tipping transfer leaves the winner unchanged', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const tie = simulatePartyShareScenario(rows, {
      baselineShares: baseline, requestedShares: baseline.shares,
      seatOverrides: { 'gb-1': { method: SEAT_DONOR_TRANSFER_METHOD, sourceParty: 'Labour', destinationParty: 'Conservative', points: 10 } },
    });
    expect(tie[0].simulatedCandidates[0].share).toBeCloseTo(0.5);
    expect(tie[0].projectedParty).toBe('Labour');
    const noFlip = simulatePartyShareScenario(rows, {
      baselineShares: baseline, requestedShares: baseline.shares,
      seatOverrides: { 'gb-1': { method: SEAT_DONOR_TRANSFER_METHOD, sourceParty: 'Labour', destinationParty: 'Conservative', points: 1 } },
    });
    expect(noFlip[0].projectedParty).toBe('Labour');
    expect(noFlip[0].scenarioWinnerChanged).toBe(false);
    expect(noFlip[0].majority).toBe(18);
  });

  test('local donor transfer rejects ineligible donors, unavailable support and NI targets in GB scope', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const make = (id, sourceParty, points) => simulatePartyShareScenario(rows, {
      baselineShares: baseline, requestedShares: baseline.shares,
      seatOverrides: { [id]: { method: SEAT_DONOR_TRANSFER_METHOD, sourceParty, destinationParty: 'Conservative', points } },
    });
    expect(() => make('gb-1', 'Green', 1)).toThrow(/declared candidates/);
    expect(() => make('gb-1', 'Labour', 61)).toThrow(/available share/);
    expect(() => make('ni-1', 'Independent', 1)).toThrow(/outside the selected GB scope/);
  });

  test('the seat tipping sweep applies equal transfers and reports every winner transition', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const seat = simulatePartyShareScenario(rows, { baselineShares: baseline, requestedShares: baseline.shares })[0];
    const candidates = [0, 1, 5, 10, 11].map((points) => {
      const output = applySeatDonorTransfer(seat.simulatedCandidates, { sourceParty: 'Labour', destinationParty: 'Conservative', points, validVotes: seat.validVotes });
      return { points, winner: output[0].party };
    });
    expect(candidates.map((row) => row.winner)).toEqual(['Labour', 'Labour', 'Labour', 'Labour', 'Conservative']);
    expect(() => applySeatDonorTransfer(seat.simulatedCandidates, { sourceParty: 'Green', destinationParty: 'Conservative', points: 1 })).toThrow(/declared candidates/);
  });

  test('the Election Night matched transfer can flip one seat while preserving every national party vote total', () => {
    const gameSeats = [
      { id: 'incoming', name: 'Incoming seat', country: 'England', partyGroup: 'Conservative', validVotes: 100, winnerVotes: 55, winnerShare: 0.55, majority: 10, member: 'Con candidate', candidates: [
        { name: 'Con candidate', party: 'Conservative', partyGroup: 'Conservative', votes: 55 },
        { name: 'Lab candidate', party: 'Labour', partyGroup: 'Labour', votes: 45 },
      ] },
      { id: 'offset', name: 'Offset seat', country: 'Scotland', partyGroup: 'Labour', validVotes: 900, winnerVotes: 540, winnerShare: 0.6, majority: 180, member: 'Lab candidate two', candidates: [
        { name: 'Lab candidate two', party: 'Labour', partyGroup: 'Labour', votes: 540 },
        { name: 'Con candidate two', party: 'Conservative', partyGroup: 'Conservative', votes: 360 },
      ] },
    ];
    const baseline = calculateBaselineShares(gameSeats, { geography: 'GB' });
    const before = simulatePartyShareScenario(gameSeats, { baselineShares: baseline, requestedShares: baseline.shares, geography: 'GB' });
    const after = simulatePartyShareScenario(gameSeats, {
      baselineShares: baseline, requestedShares: baseline.shares, geography: 'GB',
      seatOverrides: {
        incoming: { method: SEAT_DONOR_TRANSFER_METHOD, sourceParty: 'Conservative', destinationParty: 'Labour', points: 6 },
        offset: { method: SEAT_DONOR_TRANSFER_METHOD, sourceParty: 'Labour', destinationParty: 'Conservative', points: 6 / 900 * 100 },
      },
    });
    const beforeCounts = calculateScenarioSeatCounts(before, { geography: 'GB' });
    const afterCounts = calculateScenarioSeatCounts(after, { geography: 'GB' });
    const afterShares = calculateScenarioShares(after, { geography: 'GB' });
    expect(beforeCounts.Labour).toBe(1);
    expect(afterCounts.Labour).toBe(2);
    expect(after[0].projectedParty).toBe('Labour');
    expect(after[1].projectedParty).toBe('Labour');
    expect(afterShares.validVotes).toBe(baseline.validVotes);
    expect(afterShares.shares.Labour).toBeCloseTo(baseline.shares.Labour, 8);
    expect(afterShares.shares.Conservative).toBeCloseTo(baseline.shares.Conservative, 8);
  });

  test('candidate withdrawal conserves valid votes across an explicit transfer and abstention split', () => {
    const seat = {
      id: 'three-way', name: 'Three-way seat', country: 'England', partyGroup: 'Labour', validVotes: 1000,
      candidates: [
        { name: 'Lab candidate', party: 'Labour', votes: 550 },
        { name: 'Con candidate', party: 'Conservative', votes: 400 },
        { name: 'Green candidate', party: 'Green', votes: 50 },
      ],
    };
    const baseline = calculateBaselineShares([seat], { geography: 'GB' });
    const simulated = simulatePartyShareScenario([seat], { baselineShares: baseline, requestedShares: baseline.shares })[0];
    const withdrawnCandidateId = simulated.simulatedCandidates.find((row) => row.party === 'Labour').id;
    const result = applyCandidateWithdrawal(simulated, {
      withdrawnCandidateId, recipientParty: 'Conservative', transferPercent: 50, abstentionPercent: 50,
    });
    expect(result.simulatedCandidates.map((row) => row.party)).not.toContain('Labour');
    expect(result.validVotes).toBeCloseTo(725);
    expect(result.scenarioAdjustment.transferredVotes).toBeCloseTo(275);
    expect(result.scenarioAdjustment.abstainedVotes).toBeCloseTo(275);
    expect(result.simulatedCandidates.reduce((sum, row) => sum + row.share * result.validVotes, 0)).toBeCloseTo(result.validVotes);
    expect(result.projectedParty).toBe('Conservative');
    const allTransfer = applyCandidateWithdrawal(simulated, {
      withdrawnCandidateId, recipientParty: 'Conservative', transferPercent: 100, abstentionPercent: 0,
    });
    const allAbstain = applyCandidateWithdrawal(simulated, {
      withdrawnCandidateId, recipientParty: 'Conservative', transferPercent: 0, abstentionPercent: 100,
    });
    expect(allTransfer.validVotes).toBe(1000);
    expect(allTransfer.scenarioAdjustment.abstainedVotes).toBe(0);
    expect(allAbstain.validVotes).toBe(450);
    expect(allAbstain.scenarioAdjustment.transferredVotes).toBe(0);
    expect(() => applyCandidateWithdrawal(simulated, {
      withdrawnCandidateId, recipientParty: 'Conservative', transferPercent: 40, abstentionPercent: 40,
    })).toThrow(/total exactly 100%/);
    expect(() => applyCandidateWithdrawal(simulated, {
      withdrawnCandidateId, recipientParty: 'Reform UK', transferPercent: 50, abstentionPercent: 50,
    })).toThrow(/recipient party needs a declared candidate/);
  });

  test('candidate withdrawal removes one named candidate without collapsing same-party candidates', () => {
    const seat = {
      id: 'independents', name: 'Multiple independent candidates', country: 'England', partyGroup: 'Independent', validVotes: 100,
      candidates: [
        { name: 'Independent A', party: 'Independent', votes: 30 },
        { name: 'Independent B', party: 'Independent', votes: 20 },
        { name: 'Lab candidate', party: 'Labour', votes: 50 },
      ],
    };
    const baseline = calculateBaselineShares([seat], { geography: 'GB' });
    const simulated = simulatePartyShareScenario([seat], { baselineShares: baseline, requestedShares: baseline.shares })[0];
    const candidate = simulated.simulatedCandidates.find((row) => row.name === 'Independent A');
    const result = applyCandidateWithdrawal(simulated, {
      withdrawnCandidateId: candidate.id, recipientParty: 'Labour', transferPercent: 100, abstentionPercent: 0,
    });
    expect(result.simulatedCandidates.some((row) => row.name === 'Independent A')).toBe(false);
    expect(result.simulatedCandidates.some((row) => row.name === 'Independent B')).toBe(true);
    expect(result.validVotes).toBe(100);
  });

  test('turnout shock adds only eligible votes with an explicit composition and conserves the new valid total', () => {
    const baseline = calculateBaselineShares(rows, { geography: 'GB' });
    const simulated = simulatePartyShareScenario(rows, { baselineShares: baseline, requestedShares: baseline.shares })[0];
    const result = applyTurnoutShock(simulated, {
      additionalVotes: 100, partyComposition: { Labour: 50, Conservative: 50 },
    });
    expect(result.validVotes).toBe(200);
    expect(result.simulatedCandidates[0].share * result.validVotes).toBeCloseTo(110);
    expect(result.simulatedCandidates[1].share * result.validVotes).toBeCloseTo(90);
    expect(result.simulatedCandidates.reduce((sum, row) => sum + row.share * result.validVotes, 0)).toBeCloseTo(200);
    const tie = applyTurnoutShock(simulated, { additionalVotes: 20, partyComposition: { Labour: 0, Conservative: 100 } });
    expect(tie.simulatedCandidates[0].share).toBeCloseTo(0.5);
    expect(tie.simulatedCandidates[1].share).toBeCloseTo(0.5);
    expect(tie.projectedParty).toBe('Labour');
    expect(tie.majority).toBe(0);
    const oddBallots = applyTurnoutShock(simulated, {
      additionalVotes: 101, partyComposition: { Labour: 33, Conservative: 67 },
    });
    expect(oddBallots.validVotes).toBe(201);
    expect(oddBallots.simulatedCandidates.reduce((sum, row) => sum + row.share * oddBallots.validVotes, 0)).toBeCloseTo(201);
    expect(oddBallots.simulatedCandidates.find((row) => row.party === 'Labour').scenarioVotes).toBe(93);
    expect(oddBallots.simulatedCandidates.find((row) => row.party === 'Conservative').scenarioVotes).toBe(108);
    expect(() => applyTurnoutShock(simulated, {
      additionalVotes: 100, partyComposition: { Labour: 60, Conservative: 30 },
    })).toThrow(/total exactly 100%/);
    expect(() => applyTurnoutShock(simulated, {
      additionalVotes: 100, partyComposition: { Labour: 50, 'Not on ballot': 50 },
    })).toThrow(/declared candidate/);
  });

});
