import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  allocateDhondt,
  compare2019NotionalWith2024,
  modelFixedVoteDhondt,
} from './election-lab.mjs';

function seat({ id, name = id, region = 'North East', country = 'England', candidates, partyGroup, validVotes }) {
  return { id, name, region, country, candidates, partyGroup, validVotes };
}

describe('D’Hondt allocation', () => {
  test('allocates a worked three-list example using successive quotients', () => {
    const result = allocateDhondt([
      { id: 'party:Alpha', label: 'Alpha', party: 'Alpha', votes: 1000 },
      { id: 'party:Beta', label: 'Beta', party: 'Beta', votes: 500 },
      { id: 'party:Gamma', label: 'Gamma', party: 'Gamma', votes: 300 },
    ], 5);
    expect(Object.fromEntries(result.map((list) => [list.party, list.seats]))).toEqual({ Alpha: 3, Beta: 1, Gamma: 1 });
  });

  test('breaks an exact quotient tie by the published alphabetical rule', () => {
    const first = allocateDhondt([
      { id: 'party:Beta', label: 'Beta', votes: 1000 },
      { id: 'party:Alpha', label: 'Alpha', votes: 1000 },
    ], 1);
    expect(first.find((list) => list.label === 'Alpha').seats).toBe(1);
    expect(first.find((list) => list.label === 'Beta').seats).toBe(0);
  });

  test('rejects missing, fractional, negative or duplicate list inputs', () => {
    expect(() => allocateDhondt([{ id: 'a', label: 'A' }], 1)).toThrow(/missing is not zero/i);
    expect(() => allocateDhondt([{ id: 'a', label: 'A', votes: -1 }], 1)).toThrow(/Invalid or missing votes/);
    expect(() => allocateDhondt([{ id: 'a', label: 'A', votes: 1.5 }], 1)).toThrow(/Invalid or missing votes/);
    expect(() => allocateDhondt([
      { id: 'a', label: 'A', votes: 10 }, { id: 'a', label: 'A again', votes: 5 },
    ], 1)).toThrow(/Duplicate list ID/);
    expect(() => allocateDhondt([{ id: 'a', label: 'A', votes: 0 }], 1)).toThrow(/every list has zero/);
  });

  test('includes NI as a separate region and allocates its seat', () => {
    const result = modelFixedVoteDhondt([seat({
      id: 'N1', name: 'North Down', region: 'Northern Ireland', country: 'Northern Ireland', validVotes: 100,
      partyGroup: 'Alliance', candidates: [
        { name: 'Candidate A', partyGroup: 'Alliance', votes: 60 },
        { name: 'Candidate B', partyGroup: 'DUP', votes: 40 },
      ],
    })]);
    expect(result.regions).toHaveLength(1);
    expect(result.regions[0]).toMatchObject({ name: 'Northern Ireland', seats: 1, allocatedSeats: 1 });
    expect(result.regions[0].allocations[0]).toMatchObject({ party: 'Alliance', votes: 60, seats: 1 });
  });

  test('keeps same-party independent candidates as separate lists for allocation', () => {
    const result = modelFixedVoteDhondt([
      seat({ id: 'A1', name: 'Seat One', validVotes: 1000, partyGroup: 'Party A', candidates: [
        { name: 'Alex Independent', partyGroup: 'Independent', votes: 600 },
        { name: 'Party A Candidate', partyGroup: 'Party A', votes: 400 },
      ] }),
      seat({ id: 'A2', name: 'Seat Two', validVotes: 1000, partyGroup: 'Party A', candidates: [
        { name: 'Bryn Independent', partyGroup: 'Independent', votes: 500 },
        { name: 'Second Party A Candidate', partyGroup: 'Party A', votes: 500 },
      ] }),
    ]);
    expect(result.independentLists).toHaveLength(2);
    expect(new Set(result.independentLists.map((list) => list.id)).size).toBe(2);
    expect(result.parties.find((row) => row.party === 'Independent').votes).toBe(1100);
    expect(result.totalAllocatedSeats).toBe(2);
  });

  test('uses regional rather than national quotients and preserves every valid vote', () => {
    const result = modelFixedVoteDhondt([
      seat({ id: 'N1', region: 'North East', validVotes: 100, partyGroup: 'Alpha', candidates: [
        { name: 'A', partyGroup: 'Alpha', votes: 100 },
      ] }),
      seat({ id: 'W1', region: 'Wales', country: 'Wales', validVotes: 100, partyGroup: 'Beta', candidates: [
        { name: 'B', partyGroup: 'Beta', votes: 100 },
      ] }),
    ]);
    expect(result.totalValidVotes).toBe(200);
    expect(result.totalAllocatedSeats).toBe(2);
    expect(result.regions.map((region) => region.name)).toEqual(['North East', 'Wales']);
    expect(result.parties.map(({ party, dhondtSeats }) => [party, dhondtSeats])).toEqual([['Alpha', 1], ['Beta', 1]]);
  });

  test('does not fill missing votes or a missing candidate list with zero', () => {
    expect(() => modelFixedVoteDhondt([seat({
      id: 'N1', validVotes: 100, partyGroup: 'Alpha', candidates: [{ name: 'A', partyGroup: 'Alpha' }],
    })])).toThrow(/Candidate votes are missing or invalid/);
    expect(() => modelFixedVoteDhondt([seat({
      id: 'N1', validVotes: 100, partyGroup: 'Alpha', candidates: [],
    })])).toThrow(/candidate vote rows are missing/);
  });
});

describe('frozen release and same-boundary bridge', () => {
  const releaseDir = join(process.cwd(), 'public', 'data', 'lab-releases', 'v1');
  const declared = JSON.parse(readFileSync(join(releaseDir, '2024.json'), 'utf8'));
  const notional = JSON.parse(readFileSync(join(releaseDir, '2019-notional-2024.json'), 'utf8'));

  test('runs the frozen 650-seat dataset through all 12 2024 regions', () => {
    const result = modelFixedVoteDhondt(declared.results);
    expect(result.totalSeats).toBe(650);
    expect(result.totalAllocatedSeats).toBe(650);
    expect(result.totalValidVotes).toBe(28_809_340);
    expect(result.regions).toHaveLength(12);
    expect(result.regions.find((region) => region.name === 'Northern Ireland')).toMatchObject({ seats: 18, allocatedSeats: 18 });
    expect(result.regions.reduce((sum, region) => sum + region.seats, 0)).toBe(650);
    expect(result.parties.reduce((sum, row) => sum + row.votes, 0)).toBe(28_809_340);
  });

  test('compares 2019 notional and 2024 declared totals on identical codes', () => {
    const rows = compare2019NotionalWith2024(notional, declared);
    expect(rows.find((row) => row.party === 'Labour')).toMatchObject({
      notional2019Seats: 200,
      declared2024Seats: 411,
    });
    expect(rows.find((row) => row.party === 'Reform UK')).toMatchObject({ declared2024Seats: 5 });
    expect(rows.some((row) => row.party === 'Independent')).toBe(true);
  });

  test('rejects a cross-boundary comparison even when row counts match', () => {
    const a = { electionId: '2019-notional-2024', results: [{ id: 'A', validVotes: 1, partyGroup: 'Alpha', partyTotals: [{ partyGroup: 'Alpha', votes: 1 }] }] };
    const b = { electionId: '2024', results: [{ id: 'B', validVotes: 1, partyGroup: 'Alpha', candidates: [{ partyGroup: 'Alpha', votes: 1 }] }] };
    expect(() => compare2019NotionalWith2024(a, b)).toThrow(/same constituency codes/);
  });
});
