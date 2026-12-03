import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  ELECTION_LAB_SENSITIVITY_TOLERANCE,
  runElectionLabSensitivity,
} from './election-lab-sensitivity.mjs';

const releaseDir = join(process.cwd(), 'public', 'data', 'lab-releases', 'v1');
const declared = JSON.parse(readFileSync(join(releaseDir, '2024.json'), 'utf8'));

function seat(id, region, validVotes, labourVotes, otherVotes, otherParty = 'Conservative') {
  return {
    id,
    name: id,
    region,
    country: 'England',
    validVotes,
    partyGroup: labourVotes >= otherVotes ? 'Labour' : otherParty,
    candidates: [
      { name: `${id} Labour`, party: 'Labour', partyGroup: 'Labour', votes: labourVotes },
      { name: `${id} ${otherParty}`, party: otherParty, partyGroup: otherParty, votes: otherVotes },
    ],
  };
}

describe('Election Lab A/B regional-swing sensitivity', () => {
  test('balances the actual valid-vote-weighted GB aggregate after candidate eligibility and clipping', () => {
    const result = runElectionLabSensitivity(declared.results, {
      scope: 'GB', party: 'Labour', nationalSwingPoints: 4,
      focusRegion: 'Yorkshire and The Humber', focusMultiplier: 2,
    });

    expect(result.seatCount).toBe(632);
    expect(result.focusSwingPoints).toBe(8);
    expect(Number.isFinite(result.outsideSwingPoints)).toBe(true);
    expect(result.aggregateMatches).toBe(true);
    expect(Math.abs(result.aggregateDifference)).toBeLessThanOrEqual(ELECTION_LAB_SENSITIVITY_TOLERANCE);
    expect(result.rows.some((row) => row.aFlip || row.bFlip || row.a.winner !== row.b.winner)).toBe(true);
    expect(result.rows.every((row) => Number.isFinite(row.before.marginPoints)
      && Number.isFinite(row.a.marginPoints) && Number.isFinite(row.b.marginPoints))).toBe(true);
  });

  test('keeps Northern Ireland separate and identifies that A and B coincide in its single-region scope', () => {
    const result = runElectionLabSensitivity(declared.results, { scope: 'NI', party: 'Labour', nationalSwingPoints: 4 });

    expect(result.seatCount).toBe(18);
    expect(result.scopeLabel).toMatch(/Northern Ireland/);
    expect(result.outsideSwingPoints).toBeNull();
    expect(result.runBTargetShare).toBe(result.runATargetShare);
    expect(result.rows.every((row) => row.a.winner === row.b.winner
      && row.a.marginPoints === row.b.marginPoints)).toBe(true);
  });

  test('supports a negative swing and still checks the measured aggregate rather than the requested delta', () => {
    const result = runElectionLabSensitivity(declared.results, {
      scope: 'GB', party: 'Labour', nationalSwingPoints: -4,
      focusRegion: 'Yorkshire and The Humber', focusMultiplier: 2,
    });

    expect(result.runATargetShare).toBeLessThan(result.baselineTargetShare);
    expect(result.aggregateMatches).toBe(true);
  });

  test('reports when a concentrated swing cannot be balanced within the off-focus share caps', () => {
    const result = runElectionLabSensitivity([
      seat('focus-heavy', 'Yorkshire and The Humber', 900, 450, 450),
      seat('outside-light', 'North East', 100, 50, 50),
    ], {
      scope: 'GB', party: 'Labour', nationalSwingPoints: 20,
      focusRegion: 'Yorkshire and The Humber', focusMultiplier: 2,
    });

    expect(result.outsideSwingPoints).toBe(-100);
    expect(result.aggregateMatches).toBe(false);
    expect(result.runBTargetShare).toBeGreaterThan(result.runATargetShare);
  });

  test('absent target candidates retain the declared slate and zero-vote geographies fail clearly', () => {
    const result = runElectionLabSensitivity([
      seat('focus', 'Yorkshire and The Humber', 100, 40, 60),
      {
        id: 'absent', name: 'Absent', region: 'North East', country: 'England', validVotes: 100,
        partyGroup: 'Conservative',
        candidates: [{ name: 'Candidate', party: 'Conservative', partyGroup: 'Conservative', votes: 100 }],
      },
    ], { party: 'Labour', nationalSwingPoints: 4, focusRegion: 'Yorkshire and The Humber' });

    const absent = result.rows.find((row) => row.id === 'absent');
    expect(absent.targetEligible).toBe(false);
    expect(absent.before.winner).toBe('Conservative');
    expect(absent.a.winner).toBe('Conservative');
    expect(absent.reason).toMatch(/no declared candidate/);
    expect(() => runElectionLabSensitivity([seat('zero', 'Yorkshire and The Humber', 0, 0, 0)], {}))
      .toThrow(/no recorded valid votes/i);
  });
});
