import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalPartyName } from '../src/lib/parties.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BUILD_DIR = join(ROOT, 'public', 'data');
const RELEASES_DIR = join(BUILD_DIR, 'lab-releases');
const releaseVersion = process.argv[2] || 'v1';
if (!/^v[1-9]\d*$/.test(releaseVersion)) {
  throw new Error('Pass a new immutable release version such as v1 or v2.');
}

const outputDir = join(RELEASES_DIR, releaseVersion);
if (existsSync(outputDir)) {
  throw new Error(`${outputDir} already exists. Frozen releases are never overwritten; choose a new version.`);
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const sourceManifest = readJson(join(BUILD_DIR, 'manifest.json'));
const findElection = (id) => {
  const descriptor = sourceManifest.elections.find((item) => item.id === id);
  if (!descriptor) throw new Error(`Generated manifest has no ${id} election.`);
  return descriptor;
};

const declaredDescriptor = findElection('2024');
const notionalDescriptor = findElection('2019-notional-2024');
if (declaredDescriptor.isNotional || !notionalDescriptor.isNotional
  || declaredDescriptor.boundarySetId !== '2024' || notionalDescriptor.boundarySetId !== '2024') {
  throw new Error('The release requires 2024 declared results and the published 2019 notional results on 2024 boundaries.');
}

const files = [
  { source: join(BUILD_DIR, declaredDescriptor.resultsFile), name: '2024.json', kind: 'declared-results' },
  { source: join(BUILD_DIR, notionalDescriptor.resultsFile), name: '2019-notional-2024.json', kind: 'published-notional-results' },
  { source: join(BUILD_DIR, declaredDescriptor.boundariesFile), name: '2024-boundaries.geojson', kind: 'geometry' },
];
for (const file of files) {
  if (!existsSync(file.source)) throw new Error(`Missing generated input ${file.source}. Run npm run build:data first.`);
}

const readBundle = (file) => {
  const bundle = readJson(file.source);
  const expectedId = file.kind === 'declared-results' ? '2024' : '2019-notional-2024';
  if (bundle.schemaVersion !== 1 || bundle.electionId !== expectedId || !Array.isArray(bundle.results)) {
    throw new Error(`${file.source} has an unexpected election data contract.`);
  }
  return bundle;
};
const declared = readBundle(files[0]);
const notional = readBundle(files[1]);
const geometry = readJson(files[2].source);

function electionReconciliation(descriptor, bundle, notionalResult) {
  const results = bundle.results;
  if (results.length !== 650 || new Set(results.map((seat) => seat.id)).size !== 650) {
    throw new Error(`${descriptor.id} must contain exactly 650 unique seats.`);
  }
  const idSet = new Set(results.map((seat) => seat.id));
  if (results.some((seat) => seat.boundarySetId !== '2024')) {
    throw new Error(`${descriptor.id} includes a row outside 2024 constituency boundaries.`);
  }
  const rows = results.map((seat) => {
    const voteRows = notionalResult ? seat.partyTotals : seat.candidates;
    if (!Array.isArray(voteRows) || !voteRows.length) {
      throw new Error(`${descriptor.id} is missing ${notionalResult ? 'party aggregate' : 'candidate'} vote rows for ${seat.name}.`);
    }
    if (!Number.isSafeInteger(seat.validVotes) || seat.validVotes < 0 || !Number.isSafeInteger(seat.electorate) || seat.electorate < 0) {
      throw new Error(`${descriptor.id} has missing electorate or valid-vote totals for ${seat.name}; missing values are not zero.`);
    }
    let rowVotes = 0;
    voteRows.forEach((row) => {
      const party = row.partyGroup || row.partyOfficial || row.party;
      if (!party || !Number.isSafeInteger(row.votes) || row.votes < 0) {
        throw new Error(`${descriptor.id} has a missing party label or vote total in ${seat.name}; missing values are not zero.`);
      }
      rowVotes += row.votes;
    });
    if (rowVotes !== seat.validVotes) {
      throw new Error(`${descriptor.id} ${seat.name} vote rows sum to ${rowVotes}, not the published ${seat.validVotes}.`);
    }
    if (!seat.region || !seat.country || !seat.partyGroup) {
      throw new Error(`${descriptor.id} is missing region, country or winning-party data for ${seat.name}.`);
    }
    return { seat, voteRows, rowVotes };
  });
  const sum = (field) => rows.reduce((total, row) => total + row.seat[field], 0);
  const invalidKnown = rows.filter((row) => Number.isSafeInteger(row.seat.invalidVotes) && row.seat.invalidVotes >= 0).length;
  const invalidTotal = invalidKnown === rows.length
    ? rows.reduce((total, row) => total + row.seat.invalidVotes, 0) : null;
  const partyVotes = new Map();
  const fptpSeats = new Map();
  const regionalSeats = new Map();
  rows.forEach(({ seat, voteRows }) => {
    const regionKey = `${seat.country} · ${seat.region}`;
    regionalSeats.set(regionKey, (regionalSeats.get(regionKey) || 0) + 1);
    const winningParty = canonicalPartyName(seat.partyGroup);
    fptpSeats.set(winningParty, (fptpSeats.get(winningParty) || 0) + 1);
    voteRows.forEach((row) => {
      const party = canonicalPartyName(row.partyGroup || row.partyOfficial || row.party);
      partyVotes.set(party, (partyVotes.get(party) || 0) + row.votes);
    });
  });
  const partyVoteRows = [...partyVotes.entries()].sort(([a], [b]) => a.localeCompare(b, 'en-GB'))
    .map(([party, votes]) => ({ party, votes }));
  if (partyVoteRows.reduce((total, row) => total + row.votes, 0) !== sum('validVotes')) {
    throw new Error(`${descriptor.id} party-vote totals do not reconcile to valid votes.`);
  }
  if (Object.values(Object.fromEntries(fptpSeats)).reduce((total, value) => total + value, 0) !== 650) {
    throw new Error(`${descriptor.id} FPTP winner seats do not reconcile to 650.`);
  }
  return {
    seatCount: rows.length,
    electorate: sum('electorate'),
    validVotes: sum('validVotes'),
    candidateOrPartyVoteRows: rows.reduce((total, row) => total + row.voteRows.length, 0),
    namedCandidates: notionalResult ? null : rows.reduce((total, row) => total + row.voteRows.filter((candidate) => candidate.name).length, 0),
    partyVotesReconcileToValidVotes: true,
    invalidVotes: invalidTotal,
    invalidVoteCoverageSeats: invalidKnown,
    fptpSeatsByParty: Object.fromEntries([...fptpSeats.entries()].sort(([a], [b]) => a.localeCompare(b, 'en-GB'))),
    partyVoteTotals: partyVoteRows,
    seatsByRegion: Object.fromEntries([...regionalSeats.entries()].sort(([a], [b]) => a.localeCompare(b, 'en-GB'))),
    seatIds: [...idSet].sort(),
  };
}

const declaredSummary = readJson(join(BUILD_DIR, declaredDescriptor.summaryFile));
const notionalSummary = readJson(join(BUILD_DIR, notionalDescriptor.summaryFile));
const declaredReconciliation = electionReconciliation(declaredDescriptor, declared, false);
const notionalReconciliation = electionReconciliation(notionalDescriptor, notional, true);
for (const [id, summary, reconciliation] of [
  ['2024', declaredSummary, declaredReconciliation],
  ['2019-notional-2024', notionalSummary, notionalReconciliation],
]) {
  if (summary.id !== id || summary.total !== 650
    || summary.totals.electorate !== reconciliation.electorate
    || summary.totals.validVotes !== reconciliation.validVotes) {
    throw new Error(`${id} does not reconcile with the existing validated national summary.`);
  }
}

const featureIds = (geometry.features || []).map((feature) => feature.properties?.id).sort();
if (geometry.type !== 'FeatureCollection' || featureIds.length !== 650
  || new Set(featureIds).size !== 650
  || JSON.stringify(featureIds) !== JSON.stringify(declaredReconciliation.seatIds)) {
  throw new Error('The 2024 boundary geometry does not match the 650 frozen result rows.');
}

const sourceFiles = [
  { purpose: '2024 declared constituency results', path: 'data/source/hoc/constituency.csv' },
  { purpose: '2024 declared candidate results', path: 'data/source/hoc/candidate.csv' },
  { purpose: 'Parliament results snapshot used for 2019 notional totals', path: 'data/source/hoc/psephology.db' },
  { purpose: '2024 constituency boundary input', path: 'data/source/constituency.geojson' },
].map((source) => {
  const path = join(ROOT, source.path);
  if (!existsSync(path)) throw new Error(`Missing source file ${source.path}.`);
  return { ...source, sha256: sha256(path), bytes: statSync(path).size };
});

mkdirSync(outputDir, { recursive: true });
for (const file of files) copyFileSync(file.source, join(outputDir, file.name));
const artifactFiles = files.map((file) => {
  const path = join(outputDir, file.name);
  return { path: file.name, kind: file.kind, sha256: sha256(path), bytes: statSync(path).size };
});
const safeRoot = ROOT.replaceAll('\\', '/');
const sourceCommit = execFileSync('git', ['-c', `safe.directory=${safeRoot}`, 'rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
const release = {
  schemaVersion: 1,
  releaseId: `gennytracks-election-lab-${releaseVersion}`,
  releaseDate: '2026-12-03',
  sourceRepositoryCommit: sourceCommit,
  modelVersion: 'regional-dhondt-fixed-votes-v1',
  datasets: {
    declared2024: {
      id: declaredDescriptor.id,
      label: declaredDescriptor.label,
      resultType: 'declared result',
      sourceId: declaredDescriptor.sourceId,
      sourceUrl: declaredDescriptor.sourceUrl,
      sourceLicense: declaredDescriptor.sourceLicense,
      boundarySetId: declaredDescriptor.boundarySetId,
      resultFile: '2024.json',
    },
    notional2019: {
      id: notionalDescriptor.id,
      label: notionalDescriptor.label,
      resultType: 'published notional model',
      sourceId: notionalDescriptor.sourceId,
      sourceUrl: 'https://electionresults.parliament.uk/',
      sourceLicense: notionalDescriptor.sourceLicense,
      boundarySetId: notionalDescriptor.boundarySetId,
      resultFile: '2019-notional-2024.json',
    },
    geometry2024: {
      id: '2024',
      label: '2024 UK Parliament constituency boundaries',
      file: '2024-boundaries.geojson',
      featureCount: 650,
    },
  },
  method: {
    id: 'regional-dhondt-fixed-votes-v1',
    name: 'Regional list D’Hondt, fixed 2024 votes',
    input: 'The published 2024 constituency candidate votes, held fixed and summed by list within each electoral region.',
    regions: 'The nine English statistical regions, Wales, Scotland, and Northern Ireland; each region receives its 2024 constituency seat count.',
    seatsByRegion: declaredReconciliation.seatsByRegion,
    threshold: 'None.',
    independentPolicy: 'Each named independent candidate is treated as a separate one-candidate list in the candidate’s own region. The national headline aggregates those list seats under Independent; unrelated independents are not combined for allocation.',
    northernIrelandPolicy: 'Northern Ireland is included as its own 18-seat regional list; NI is not excluded or assigned to a GB region.',
    tiePolicy: 'Compare exact integer quotients by cross-multiplication. If quotient values are exactly equal, award the seat alphabetically by the list display label using en-GB ordering, then by stable list ID. This deterministic teaching convention is not a statutory countback rule.',
    allocation: 'For each available seat, award it to the eligible list with the largest votes divided by (seats already allocated + 1). No vote totals are moved between parties or constituencies.',
  },
  caveats: [
    'The 2019 notional snapshot is a published model on 2024 boundaries, not a declared 2019 result and not a candidate-level result. It is supplied for a same-boundary 2019-to-2024 comparison only.',
    'The regional list model reinterprets the fixed 2024 constituency votes. It is an illustrative counterfactual, not an observed result from a separate election.',
    'The simulation does not model candidate lists, turnout changes, campaigning, tactical voting, party entry or exit, transfer, coalition bargaining, compensatory seats, or legal threshold rules.',
    'A missing or unavailable source value remains null and is never converted to zero. In particular, unavailable invalid-vote totals are reported as null with an explicit coverage count.',
  ],
  reconciliation: {
    declared2024: declaredReconciliation,
    notional2019: notionalReconciliation,
  },
  sources: [
    {
      id: 'commons-library-2024-results',
      name: 'House of Commons Library, General election 2024 results (CBP-10009)',
      url: 'https://commonslibrary.parliament.uk/research-briefings/cbp-10009/',
      license: 'Open Parliament Licence v3.0',
      attribution: 'Contains House of Commons Library information licensed under the Open Parliament Licence v3.0.',
      localSourceFiles: sourceFiles.filter((source) => source.path.includes('hoc/constituency.csv') || source.path.includes('hoc/candidate.csv')),
    },
    {
      id: 'parliament-2019-notional',
      name: 'UK Parliament Election Results; 2019 notional result on 2024 constituencies',
      url: 'https://electionresults.parliament.uk/',
      dataRepositoryUrl: 'https://github.com/ukparliament/psephology-datasette',
      license: 'Open Parliament Licence v3.0',
      attribution: 'Contains UK Parliament information licensed under the Open Parliament Licence v3.0.',
      localSourceFiles: sourceFiles.filter((source) => source.path.endsWith('psephology.db')),
    },
    {
      id: 'automatic-knowledge-2024-boundaries',
      name: 'Automatic Knowledge UK constituencies 2024',
      url: 'https://automatic-knowledge.com/',
      license: 'Creative Commons Attribution 4.0 International (CC BY 4.0)',
      attribution: '2024 constituency geometry from Automatic Knowledge, used under CC BY 4.0.',
      localSourceFiles: sourceFiles.filter((source) => source.path.endsWith('constituency.geojson')),
    },
  ],
  reuseNotes: [
    'Keep the source names, links, and license attribution with any redistributed extract.',
    'Identify modifications when adapting the frozen results or geometry; retain this release ID and file SHA-256 values for reproducibility.',
    'Check each source’s license and attribution requirements before reuse; this release record is provenance, not a legal determination.',
  ],
  generation: {
    command: 'npm run build:data && npm run release:lab -- v1',
    inputManifest: 'public/data/manifest.json',
    sourceRepositoryCommit: sourceCommit,
  },
  files: artifactFiles,
};

writeFileSync(join(outputDir, 'manifest.json'), `${JSON.stringify(release, null, 2)}\n`);
console.log(`Created immutable ${release.releaseId}: 2024 650 declared seats, 2019 notional 650 seats, and 650 matching 2024 boundaries.`);
console.log(`Source commit ${sourceCommit}; release artifacts ${artifactFiles.map((file) => `${file.path} ${file.sha256}`).join(' | ')}`);
