import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modelFixedVoteDhondt } from '../src/lib/election-lab.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RELEASE_DIR = join(ROOT, 'public', 'data', 'lab-releases', 'v1');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const manifest = readJson(join(RELEASE_DIR, 'manifest.json'));
if (manifest.schemaVersion !== 1 || manifest.releaseId !== 'gennytracks-election-lab-v1'
  || manifest.modelVersion !== 'regional-dhondt-fixed-votes-v1') {
  throw new Error('Unexpected frozen release or model version.');
}
for (const file of manifest.files) {
  const path = join(RELEASE_DIR, file.path);
  if (statSync(path).size !== file.bytes || hash(path) !== file.sha256) {
    throw new Error(`Frozen artifact hash or byte count differs: ${file.path}`);
  }
}

const declared = readJson(join(RELEASE_DIR, '2024.json'));
const notional = readJson(join(RELEASE_DIR, '2019-notional-2024.json'));
const geometry = readJson(join(RELEASE_DIR, '2024-boundaries.geojson'));
const expectedIds = manifest.reconciliation.declared2024.seatIds;
for (const [label, bundle, expectedType] of [
  ['2024 declared results', declared, '2024'],
  ['2019 notional results', notional, '2019-notional-2024'],
]) {
  if (bundle.schemaVersion !== 1 || bundle.electionId !== expectedType || bundle.results?.length !== 650) {
    throw new Error(`${label} must retain its 650-row published result bundle.`);
  }
}
const featureIds = geometry.features?.map((feature) => feature.properties?.id).sort();
if (geometry.type !== 'FeatureCollection' || featureIds?.length !== 650
  || new Set(featureIds).size !== 650 || JSON.stringify(featureIds) !== JSON.stringify([...expectedIds].sort())) {
  throw new Error('Frozen 2024 boundary codes do not match the frozen 2024 results.');
}

function checkResults(label, bundle, expected) {
  const rows = bundle.results;
  const ids = rows.map((seat) => seat.id).sort();
  if (new Set(ids).size !== 650 || JSON.stringify(ids) !== JSON.stringify([...expected.seatIds].sort())) {
    throw new Error(`${label} seat codes do not match the release record.`);
  }
  const electorate = rows.reduce((total, seat) => total + seat.electorate, 0);
  const validVotes = rows.reduce((total, seat) => total + seat.validVotes, 0);
  if (electorate !== expected.electorate || validVotes !== expected.validVotes) {
    throw new Error(`${label} national electorate or valid-vote totals changed.`);
  }
  const invalidKnown = rows.filter((seat) => Number.isSafeInteger(seat.invalidVotes) && seat.invalidVotes >= 0).length;
  const invalidVotes = invalidKnown === 650 ? rows.reduce((total, seat) => total + seat.invalidVotes, 0) : null;
  if (invalidKnown !== expected.invalidVoteCoverageSeats || invalidVotes !== expected.invalidVotes) {
    throw new Error(`${label} invalid-vote coverage changed; missing values must remain missing.`);
  }
  for (const seat of rows) {
    const voteRows = bundle.electionId === '2024' ? seat.candidates : seat.partyTotals;
    if (!Array.isArray(voteRows) || voteRows.reduce((total, row) => total + row.votes, 0) !== seat.validVotes) {
      throw new Error(`${label} vote rows do not reconcile for ${seat.name}.`);
    }
  }
}
checkResults('2024', declared, manifest.reconciliation.declared2024);
checkResults('2019 notional', notional, manifest.reconciliation.notional2019);

const model = modelFixedVoteDhondt(declared.results);
if (model.totalSeats !== 650 || model.totalAllocatedSeats !== 650
  || model.regions.reduce((sum, region) => sum + region.seats, 0) !== 650) {
  throw new Error('The frozen-vote D’Hondt run did not allocate exactly 650 seats.');
}
console.log(`Validated ${manifest.releaseId}: 2024 ${declared.results.length} declared seats, 2019 notional ${notional.results.length} seats on the same 2024 codes, ${geometry.features.length} matching boundaries, and ${model.regions.length} regional D’Hondt allocations totalling 650 seats.`);
