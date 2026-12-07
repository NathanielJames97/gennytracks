import { beforeEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { classroomAssignmentUrl, classroomWorksheetMarkdown, makeClassroomExercise, makeDiscoveryChallenge, makeHullTrailEvidence, makeRegionalTrailOptions, readDiscoveryHistory, readDiscoveryTrailProgress, saveDiscoveryAttempt, saveDiscoveryTrailProgress } from './discovery';

const seats = [
  { id: 'A', name: 'Seat A', country: 'England', region: 'North West', boundarySetId: '2024', majority: 10, turnout: 0.5, electorate: 100, validVotes: 49, invalidVotes: 1 },
  { id: 'B', name: 'Seat B', country: 'Wales', region: 'Wales', boundarySetId: '2024', majority: 20, turnout: 0.75, electorate: 200, validVotes: 149, invalidVotes: 1 },
  { id: 'C', name: 'Seat C', country: 'Scotland', region: 'Scotland', boundarySetId: '2024', majority: 30, turnout: 0.6, electorate: 300, validVotes: 179, invalidVotes: 1 },
  { id: 'D', name: 'Seat D', country: 'Northern Ireland', region: 'Northern Ireland', boundarySetId: '2024', majority: 40, turnout: 0.55, electorate: 400, validVotes: 219, invalidVotes: 1 },
  { id: 'MISSING', name: 'Missing', country: 'England', region: 'London', boundarySetId: '2024', majority: null, turnout: null, electorate: 500 },
];

describe('release-seeded national public Discovery', () => {
  test('builds replayable classroom exercises for UK, GB, and a selected nation', () => {
    const uk = makeClassroomExercise(seats, '2024-07-04', 'release-a', { scope: 'UK' });
    expect(makeClassroomExercise(seats, '2024-07-04', 'release-a', { scope: 'UK' })).toEqual(uk);
    expect(uk.options).toHaveLength(3);
    expect(uk.countries).toContain('Northern Ireland');
    expect(new Set(uk.options.map((option) => option.country)).size).toBe(3);
    expect(uk.options.map((option) => option.id)).not.toContain('MISSING');
    expect(uk.options.some((option) => option.id === uk.answerId)).toBe(true);

    const gb = makeClassroomExercise(seats, '2024-07-04', 'release-a', { scope: 'GB', metricId: 'highest-turnout' });
    expect(gb.options.every((option) => option.country !== 'Northern Ireland')).toBe(true);
    expect(new Set(gb.options.map((option) => option.country)).size).toBe(3);
    expect(gb.scope).toBe('GB');
    const walesData = [
      ...seats,
      { ...seats[1], id: 'W2', name: 'Seat W2', majority: 22 },
      { ...seats[1], id: 'W3', name: 'Seat W3', majority: 23 },
    ];
    const wales = makeClassroomExercise(walesData, '2024-07-04', 'release-a', { scope: 'Wales' });
    expect(wales.options.every((option) => option.country === 'Wales')).toBe(true);
  });

  test('withholds classroom questions when scope, inputs, or unique data are insufficient', () => {
    expect(() => makeClassroomExercise(seats, 'bad-date', 'release-a')).toThrow(/valid UTC/);
    expect(() => makeClassroomExercise(seats, '2024-07-04', 'release-a', { scope: 'Yorkshire' })).toThrow(/supported/);
    expect(makeClassroomExercise(seats.filter((seat) => seat.country === 'Northern Ireland'), '2024-07-04', 'release-a', { scope: 'Northern Ireland' })).toBeNull();
    const tied = seats.map((seat) => ({ ...seat, majority: 10 }));
    expect(makeClassroomExercise(tied, '2024-07-04', 'release-a', { scope: 'GB' })).toBeNull();
    expect(makeClassroomExercise(seats.map((seat) => ({ ...seat, boundarySetId: '2010' })), '2024-07-04', 'release-a')).toBeNull();
  });

  test('exports separate learner and lecturer documents with source and release pins', () => {
    const exercise = makeClassroomExercise(seats, '2024-07-04', 'release-a', { scope: 'UK' });
    const studentSheet = classroomWorksheetMarkdown(exercise, { releaseHash: 'a'.repeat(64) });
    const lecturerGuide = classroomWorksheetMarkdown(exercise, { releaseHash: 'a'.repeat(64), answerKey: true });
    expect(studentSheet).toContain(exercise.prompt);
    expect(studentSheet).not.toContain('Lecturer answer and evidence');
    expect(studentSheet).not.toContain(exercise.explanation);
    expect(lecturerGuide).toContain('Lecturer answer and evidence');
    expect(lecturerGuide).toContain(exercise.options.find((option) => option.id === exercise.answerId).name);
    expect(lecturerGuide).toContain('SHA-256: ' + 'a'.repeat(64));
    expect(lecturerGuide).toContain('commonslibrary.parliament.uk');
    expect(lecturerGuide).toContain('Northern Ireland');
  });

  test('student links pin the classroom inputs and remove unrelated scenario state', () => {
    const url = new URL(classroomAssignmentUrl('https://example.test/?view=compare&scenario=%7B%7D&storyDraft=private', {
      date: '2024-07-04', releaseId: 'gtr-release-v1', releaseHash: 'b'.repeat(64),
      scope: 'GB', metricId: 'highest-turnout',
    }));
    expect(url.searchParams.get('view')).toBe('discovery');
    expect(url.searchParams.get('election')).toBe('2024');
    expect(url.searchParams.get('discoveryDate')).toBe('2024-07-04');
    expect(url.searchParams.get('classScope')).toBe('GB');
    expect(url.searchParams.get('classMetric')).toBe('highest-turnout');
    expect(url.searchParams.get('classMethod')).toBe('classroom-release-seeded-comparison-v1');
    expect(url.searchParams.get('dataRelease')).toBe('gtr-release-v1');
    expect(url.searchParams.get('dataHash')).toBe('b'.repeat(64));
    expect(url.searchParams.has('scenario')).toBe(false);
    expect(url.searchParams.has('storyDraft')).toBe(false);
    expect(() => classroomAssignmentUrl('https://example.test/', { date: '2024-07-04', releaseId: 'release-a' })).toThrow(/release pin/);
    expect(() => classroomAssignmentUrl('https://example.test/', { date: '2024-07-04', releaseId: 'release-a', releaseHash: 'x', scope: 'UK', metricId: 'bad' })).toThrow(/release pin/);
  });

  test('is deterministic for the same date and release and pins a different round when either changes', () => {
    const first = makeDiscoveryChallenge(seats, '2024-07-04', 'release-a');
    expect(makeDiscoveryChallenge(seats, '2024-07-04', 'release-a')).toEqual(first);
    expect(makeDiscoveryChallenge(seats, '2024-07-05', 'release-a').id).not.toBe(first.id);
    expect(makeDiscoveryChallenge(seats, '2024-07-04', 'release-b').id).not.toBe(first.id);
    expect(first.options).toHaveLength(4);
    expect(first.methodVersion).toBe('release-seeded-national-discovery-v2');
    expect(first.coverage).toMatchObject({
      geography: 'UK Westminster constituency results',
      countries: ['England', 'Scotland', 'Wales', 'Northern Ireland'],
      excludedCountries: [],
      fullUkNationCoverage: true,
    });
    expect(new Set(first.options.map((option) => option.country)).size).toBe(4);
    expect(first.options.map((option) => option.id)).not.toContain('MISSING');
    expect(first.options.find((option) => option.id === first.answerId)).toBeTruthy();
    expect(first.source.url).toContain('commonslibrary.parliament.uk');
  });

  test('does not turn missing values into zero or publish an ambiguous tie as a unique answer', () => {
    expect(makeDiscoveryChallenge([{ ...seats[0], majority: null }], '2024-07-04', 'r')).toBeNull();
    const tied = seats.slice(0, 4).map((seat) => ({ ...seat, majority: 0, turnout: 0.5, electorate: 100 }));
    expect(makeDiscoveryChallenge(tied, '2024-07-04', 'r')).toBeNull();
    expect(makeDiscoveryChallenge(seats.slice(0, 2), '2024-07-04', 'r')).toBeNull();
  });

  test('labels incomplete nation coverage and excludes results on another boundary set', () => {
    const threeNations = seats.filter((seat) => seat.country !== 'Northern Ireland');
    const partial = makeDiscoveryChallenge(threeNations, '2024-07-04', 'partial-release');
    expect(partial.coverage).toMatchObject({
      countries: ['England', 'Scotland', 'Wales'],
      excludedCountries: ['Northern Ireland'],
      fullUkNationCoverage: false,
    });
    expect(makeDiscoveryChallenge(seats.map((seat) => ({ ...seat, boundarySetId: '2010' })), '2024-07-04', 'old-boundaries')).toBeNull();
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
    const current = JSON.parse(readFileSync('public/data/lab-releases/v1/2024.json', 'utf8'));
    const notional = JSON.parse(readFileSync('public/data/lab-releases/v1/2019-notional-2024.json', 'utf8'));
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
    expect(challenge.options).toHaveLength(4);
    expect(challenge.coverage.fullUkNationCoverage).toBe(true);
    expect(challenge.options.map((option) => option.country)).toContain('Northern Ireland');
    expect(challenge.source.url).toContain('cbp-10009');
  });

  test('published 2024 release supports national, GB-only, and Northern Ireland classroom samples', () => {
    const current = JSON.parse(readFileSync('public/data/lab-releases/v1/2024.json', 'utf8'));
    const uk = makeClassroomExercise(current.results, '2024-07-04', 'gtr-released-test', { scope: 'UK' });
    const gb = makeClassroomExercise(current.results, '2024-07-04', 'gtr-released-test', { scope: 'GB', metricId: 'highest-turnout' });
    const ni = makeClassroomExercise(current.results, '2024-07-04', 'gtr-released-test', { scope: 'Northern Ireland' });
    expect(uk.options).toHaveLength(3);
    expect(new Set(uk.options.map((option) => option.country)).size).toBe(3);
    expect(gb.options.map((option) => option.country).sort()).toEqual(['England', 'Scotland', 'Wales']);
    expect(ni.options.every((option) => option.country === 'Northern Ireland')).toBe(true);
    expect(uk.options.some((option) => option.id === uk.answerId)).toBe(true);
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
