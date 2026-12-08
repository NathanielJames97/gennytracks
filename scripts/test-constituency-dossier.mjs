import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CONSTITUENCY_DOSSIER_METHOD_VERSION, makeConstituencyDossier, makeConstituencyDossierCsv } from '../src/lib/constituency-dossier.mjs';
import { makeDiscoveryChallenge } from '../src/lib/discovery.js';
import { loadResearchReplay } from '../src/lib/research-replay.mjs';

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const pointer = await readJson('public/data/research-release.json');
const fetcher = async (url) => {
  const relative = new URL(url).pathname.replace(/^\/data\//, '');
  try { return new Response(await readFile(join('public/data', relative))); }
  catch { return new Response(null, { status: 404 }); }
};

const replay = await loadResearchReplay({ releaseId: pointer.releaseId, expectedHash: pointer.contentHash,
  electionId: '2024', compareId: '2019-notional-2024', baseUrl: 'https://test/data/', fetcher });
assert.equal(replay.status, 'ready', replay.message);
assert.equal(replay.release.releaseId, pointer.releaseId);
assert.equal(replay.release.contentHash, pointer.contentHash);
assert.equal(replay.election.isNotional, false);
assert.equal(replay.comparison.isNotional, true);
assert.equal(replay.election.boundarySetId, replay.comparison.boundarySetId);

const challengeDate = '2026-12-08';
const challenge = makeDiscoveryChallenge(replay.seats, challengeDate, pointer.releaseId);
assert.ok(challenge, 'pinned 2024 results produce a real national discovery round');
assert.equal(challenge.releaseId, pointer.releaseId);
assert.equal(challenge.date, challengeDate);
assert.equal(challenge.resultType, 'declared result');
assert.equal(challenge.boundarySetId, '2024');
assert.ok(challenge.source.url);

const byCountry = new Map();
for (const seat of replay.seats) if (!byCountry.has(seat.country)) byCountry.set(seat.country, seat);
for (const country of ['England', 'Scotland', 'Wales', 'Northern Ireland']) {
  const seat = byCountry.get(country);
  assert.ok(seat, `missing released 2024 sample for ${country}`);
  const dossier = makeConstituencyDossier({ seatId: seat.id, seatBoundarySetId: seat.boundarySetId,
    declaredDescriptor: replay.election, declaredRows: replay.seats,
    notionalDescriptor: replay.comparison, notionalRows: replay.comparisonSeats });
  assert.equal(dossier.status, 'ready', `${country}: ${dossier.status}`);
  assert.equal(dossier.declared.id, dossier.notional.id);
  assert.equal(dossier.boundarySetId, '2024');
  if (country === 'Scotland') assert.ok(dossier.declared.candidates?.length > 0, 'Scotland sample includes named 2024 candidates');
}

const challengeCountries = new Set(challenge.options.map((option) => option.country));
assert.ok(challenge.options.length >= 3 && challenge.options.length <= 4);
assert.equal(challengeCountries.size, challenge.options.length, 'challenge options represent distinct UK nations');
for (const option of challenge.options) {
  const seat = replay.seats.find((row) => row.id === option.id);
  assert.ok(seat, `challenge seat ${option.id} exists in the pinned release`);
  assert.equal(option.boundarySetId, '2024');
  const dossier = makeConstituencyDossier({ seatId: seat.id, seatBoundarySetId: seat.boundarySetId,
    declaredDescriptor: replay.election, declaredRows: replay.seats,
    notionalDescriptor: replay.comparison, notionalRows: replay.comparisonSeats });
  assert.equal(dossier.status, 'ready', `challenge route to ${seat.name} opens its same-boundary dossier`);
}

const nonYorkshire = byCountry.get('Scotland');
const paired = makeConstituencyDossier({ seatId: nonYorkshire.id, seatBoundarySetId: nonYorkshire.boundarySetId,
  declaredDescriptor: replay.election, declaredRows: replay.seats,
  notionalDescriptor: replay.comparison, notionalRows: replay.comparisonSeats });
assert.ok(paired.partyRows.length > 0);
assert.equal(paired.declared.boundarySetId, '2024');
const sourceById = new Map(replay.manifest.sources.map((source) => [source.id, source]));
const csv = makeConstituencyDossierCsv({ dossier: paired, seat: nonYorkshire, release: replay.release,
  declaredDescriptor: replay.election, notionalDescriptor: replay.comparison,
  declaredSource: sourceById.get(replay.election.sourceId), notionalSource: sourceById.get(replay.comparison.sourceId) });
assert.ok(csv.rows.some((row) => row[csv.headers.indexOf('record_type')] === 'declared-candidate'));
assert.ok(csv.rows.every((row) => row.length === csv.headers.length), 'CSV rows align with the declared schema');
assert.equal(csv.rows[0][csv.headers.indexOf('data_release_sha256')], pointer.contentHash);
assert.equal(csv.rows[0][csv.headers.indexOf('method_version')], CONSTITUENCY_DOSSIER_METHOD_VERSION);
assert.ok(csv.rows[0][csv.headers.indexOf('declared_source_url')]);
assert.equal(makeConstituencyDossier({ seatId: nonYorkshire.id, seatBoundarySetId: '2010',
  declaredDescriptor: replay.election, declaredRows: replay.seats,
  notionalDescriptor: replay.comparison, notionalRows: replay.comparisonSeats }).status, 'boundary-mismatch');
assert.equal(makeConstituencyDossier({ seatId: 'missing-code', seatBoundarySetId: '2024',
  declaredDescriptor: replay.election, declaredRows: replay.seats,
  notionalDescriptor: replay.comparison, notionalRows: replay.comparisonSeats }).status, 'missing-result');

const incomplete = makeConstituencyDossier({ seatId: 'sample', seatBoundarySetId: '2024',
  declaredDescriptor: replay.election, declaredRows: [{ id: 'sample', boundarySetId: '2024', party: 'Labour', majority: 10, partyTotals: [{ party: 'Labour', votes: 10 }] }],
  notionalDescriptor: replay.comparison, notionalRows: [{ id: 'sample', boundarySetId: '2024', party: 'Conservative', majority: 6, partyTotals: [{ party: 'Conservative', votes: 8 }] }] });
assert.equal(incomplete.status, 'ready');
assert.equal(incomplete.winnerPartyChanged, true);
assert.equal(incomplete.majorityDifference, 4);
assert.deepEqual(incomplete.partyRows.find((row) => row.party === 'Labour'),
  { party: 'Labour', declaredVotes: 10, notionalVotes: null, change: null });
const incompleteCsv = makeConstituencyDossierCsv({ dossier: incomplete, seat: { id: 'sample', name: 'Sample seat' },
  release: replay.release, declaredDescriptor: replay.election, notionalDescriptor: replay.comparison });
const labour = incompleteCsv.rows.find((row) => row[incompleteCsv.headers.indexOf('record_type')] === 'party-total-comparison'
  && row[incompleteCsv.headers.indexOf('party')] === 'Labour');
assert.equal(labour[incompleteCsv.headers.indexOf('votes')], 10);
assert.equal(labour[incompleteCsv.headers.indexOf('notional_party_votes')], '');
assert.equal(labour[incompleteCsv.headers.indexOf('vote_difference')], '');
const changeRow = incompleteCsv.rows.find((row) => row[incompleteCsv.headers.indexOf('record_type')] === 'seat-change-summary');
assert.equal(changeRow[incompleteCsv.headers.indexOf('winner_party_changed')], true);
assert.equal(changeRow[incompleteCsv.headers.indexOf('majority_difference_votes')], 4);

const unavailable = await loadResearchReplay({ releaseId: 'gtr-00000000000000000000',
  electionId: '2024', compareId: '2019-notional-2024', baseUrl: 'https://test/data/', fetcher });
assert.equal(unavailable.status, 'archive-unavailable');

console.log(`Verified ${replay.seats.length} declared and ${replay.comparisonSeats.length} notional seats from pinned ${pointer.releaseId}; ${challenge.options.map((option) => `${option.name} (${option.country})`).join(', ')} challenge choices open same-boundary dossiers; all four UK nations have coverage; missing values stay missing.`);
