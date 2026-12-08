import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { makeConstituencyDossier } from '../src/lib/constituency-dossier.mjs';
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

const nonYorkshire = byCountry.get('Scotland');
const paired = makeConstituencyDossier({ seatId: nonYorkshire.id, seatBoundarySetId: nonYorkshire.boundarySetId,
  declaredDescriptor: replay.election, declaredRows: replay.seats,
  notionalDescriptor: replay.comparison, notionalRows: replay.comparisonSeats });
assert.ok(paired.partyRows.length > 0);
assert.equal(paired.declared.boundarySetId, '2024');
assert.equal(makeConstituencyDossier({ seatId: nonYorkshire.id, seatBoundarySetId: '2010',
  declaredDescriptor: replay.election, declaredRows: replay.seats,
  notionalDescriptor: replay.comparison, notionalRows: replay.comparisonSeats }).status, 'boundary-mismatch');
assert.equal(makeConstituencyDossier({ seatId: 'missing-code', seatBoundarySetId: '2024',
  declaredDescriptor: replay.election, declaredRows: replay.seats,
  notionalDescriptor: replay.comparison, notionalRows: replay.comparisonSeats }).status, 'missing-result');

const incomplete = makeConstituencyDossier({ seatId: 'sample', seatBoundarySetId: '2024',
  declaredDescriptor: replay.election, declaredRows: [{ id: 'sample', boundarySetId: '2024', partyTotals: [{ party: 'Labour', votes: 10 }] }],
  notionalDescriptor: replay.comparison, notionalRows: [{ id: 'sample', boundarySetId: '2024', partyTotals: [{ party: 'Conservative', votes: 8 }] }] });
assert.equal(incomplete.status, 'ready');
assert.deepEqual(incomplete.partyRows.find((row) => row.party === 'Labour'),
  { party: 'Labour', declaredVotes: 10, notionalVotes: null, change: null });

const unavailable = await loadResearchReplay({ releaseId: 'gtr-00000000000000000000',
  electionId: '2024', compareId: '2019-notional-2024', baseUrl: 'https://test/data/', fetcher });
assert.equal(unavailable.status, 'archive-unavailable');

console.log(`Verified ${replay.seats.length} declared seats and ${replay.comparisonSeats.length} notional seats from pinned ${pointer.releaseId}; England, Scotland, Wales and Northern Ireland dossiers pair on 2024 boundaries; missing values stay missing.`);
