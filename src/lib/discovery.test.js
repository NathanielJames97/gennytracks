import { beforeEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeDiscoveryChallenge, makeHullTrailEvidence, makeRegionalTrailOptions, readDiscoveryHistory, readDiscoveryTrailProgress, saveDiscoveryAttempt, saveDiscoveryTrailProgress } from './discovery';

const seats = [
  { id: 'A', name: 'Seat A', country: 'England', region: 'North West', majority: 10, turnout: 0.5, electorate: 100, validVotes: 49, invalidVotes: 1 },
  { id: 'B', name: 'Seat B', country: 'Wales', region: 'Wales', majority: 20, turnout: 0.75, electorate: 200, validVotes: 149, invalidVotes: 1 },
  { id: 'C', name: 'Seat C', country: 'Scotland', region: 'Scotland', majority: 30, turnout: 0.6, electorate: 300, validVotes: 179, invalidVotes: 1 },
  { id: 'MISSING', name: 'Missing', country: 'England', region: 'London', majority: null, turnout: null, electorate: 400 },
];

describe('release-seeded public Discovery', () => {
  test('is deterministic for the same date and release and pins a different round when either changes', () => {
    const first = makeDiscoveryChallenge(seats, '2024-07-04', 'release-a');
    expect(makeDiscoveryChallenge(seats, '2024-07-04', 'release-a')).toEqual(first);
    expect(makeDiscoveryChallenge(seats, '2024-07-05', 'release-a').id).not.toBe(first.id);
    expect(makeDiscoveryChallenge(seats, '2024-07-04', 'release-b').id).not.toBe(first.id);
    expect(first.options).toHaveLength(3);
    expect(first.options.map((option) => option.id)).not.toContain('MISSING');
    expect(first.options.find((option) => option.id === first.answerId)).toBeTruthy();
    expect(first.source.url).toContain('commonslibrary.parliament.uk');
  });

  test('does not turn missing values into zero or publish an ambiguous tie as a unique answer', () => {
    expect(makeDiscoveryChallenge([{ ...seats[0], majority: null }], '2024-07-04', 'r')).toBeNull();
    const tied = [1, 2, 3].map((id) => ({ ...seats[0], id: String(id), majority: 0 }));
    expect(makeDiscoveryChallenge(tied, '2024-07-04', 'r')).toBeNull();
  });

  test('uses the declared Hull case and matches only shared-boundary results', () => {
    const ids = ['E14001313', 'E14001314', 'E14001315', 'E14001087', 'E14001127', 'E14001250'];
    const current = ids.map((id, i) => ({ id, name: `Hull ${i}`, partyGroup: i === 2 ? 'Green' : 'Labour', boundarySetId: '2024' }));
    const notional = ids.map((id) => ({ id, partyGroup: 'Labour', boundarySetId: '2024' }));
    const evidence = makeHullTrailEvidence(current, notional);
    expect(evidence).toHaveLength(6);
    expect(evidence.filter((row) => row.changed).map((row) => row.id)).toEqual(['E14001315']);
    expect(makeHullTrailEvidence(current, notional.map((row) => ({ ...row, boundarySetId: '2010' })))).toHaveLength(0);
  });

  test('released election files produce the six named Hull rows and one verified winner change', () => {
    const current = JSON.parse(readFileSync('public/data/elections/2024.json', 'utf8'));
    const notional = JSON.parse(readFileSync('public/data/elections/2019-notional-2024.json', 'utf8'));
    const evidence = makeHullTrailEvidence(current, notional);
    expect(evidence.map((row) => row.name)).toEqual([
      'Kingston upon Hull East',
      'Kingston upon Hull North and Cottingham',
      'Kingston upon Hull West and Haltemprice',
      'Beverley and Holderness',
      'Bridlington and The Wolds',
      'Goole and Pocklington',
    ]);
    expect(evidence.filter((row) => row.changed).map((row) => [row.name, row.baselineWinner, row.selectedWinner])).toEqual([
      ['Kingston upon Hull West and Haltemprice', 'Conservative', 'Labour'],
    ]);
    const challenge = makeDiscoveryChallenge(current.results, '2024-07-04', 'gtr-released-test');
    expect(challenge.options).toHaveLength(3);
    expect(challenge.source.url).toContain('cbp-10009');
  });

  test('includes real geography groups beyond Yorkshire and keeps progress local', () => {
    const rows = [
      ...seats,
      { id: 'NI', name: 'NI seat', country: 'Northern Ireland', region: 'Northern Ireland', majority: 40, turnout: 0.7, electorate: 100 },
      { id: 'YH', name: 'Yorkshire seat', country: 'England', region: 'Yorkshire and The Humber', majority: 5 },
    ];
    expect(makeRegionalTrailOptions(rows, '2024-07-04', 'r').map((row) => row.group)).toEqual([
      'England outside Yorkshire and The Humber', 'Scotland', 'Wales', 'Northern Ireland',
    ]);
    let stored = null;
    const storage = { getItem: vi.fn(() => stored), setItem: vi.fn((_key, value) => { stored = value; }) };
    const round = makeDiscoveryChallenge(seats, '2024-07-04', 'r');
    const history = saveDiscoveryAttempt(round, round.answerId, storage, '2024-07-04T12:00:00.000Z');
    expect(history[0].correct).toBe(true);
    expect(readDiscoveryHistory(storage)).toEqual(history);
    saveDiscoveryTrailProgress('r', '2024-07-04', { hullGuess: 'E14001315', hullRevealed: true }, storage, '2024-07-04T12:01:00.000Z');
    expect(readDiscoveryTrailProgress(storage)['r:2024-07-04']).toMatchObject({ hullGuess: 'E14001315', hullRevealed: true, regionalRevealed: false });
    expect(storage.setItem).toHaveBeenCalledTimes(2);
  });
});
