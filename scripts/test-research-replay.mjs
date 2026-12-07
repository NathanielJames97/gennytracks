import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { canonicalJson, loadResearchReplay } from '../src/lib/research-replay.mjs';

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const bytes = (value) => new TextEncoder().encode(JSON.stringify(value));
const hash = (value) => createHash('sha256').update(value).digest('hex');
const file = (path, value) => {
  const body = bytes(value);
  return { path, body, entry: { path, bytes: body.byteLength, sha256: hash(body) } };
};

function makeRelease(items) {
  const content = {
    schemaVersion: 1,
    dataCatalogue: { schemaVersion: 1, updatedAt: null, sources: [], boundarySets: [] },
    methods: {},
    files: items.map((item) => item.entry).sort((a, b) => a.path.localeCompare(b.path, 'en')),
  };
  const contentHash = hash(new TextEncoder().encode(canonicalJson(content)));
  return { ...content, contentHash, releaseId: `gtr-${contentHash.slice(0, 20)}` };
}

function responses(release, items, overrides = {}) {
  const table = new Map(items.map((item) => [`https://test/data/${item.entry.path}`, item.body]));
  for (const [path, value] of Object.entries(overrides)) {
    table.set(`https://test/data/${path}`, value instanceof Uint8Array ? value : bytes(value));
  }
  table.set(`https://test/data/research-releases/${release.releaseId}.json`, bytes(release));
  return async (url) => {
    const body = table.get(String(url));
    return body ? new Response(body) : new Response('', { status: 404 });
  };
}

const boundaries = { type: 'FeatureCollection', features: [] };
const currentRows = [{ id: 'E00000001', name: 'Example Seat', partyGroup: 'Labour' }];
const notionalRows = [{ id: 'E00000001', name: 'Example Seat', partyGroup: 'Conservative' }];

const currentManifest = {
  schemaVersion: 1,
  defaultElection: '2024',
  elections: [
    { id: '2024', label: '2024 declared results', resultType: 'declared result', boundarySetId: '2024', resultsFile: 'elections/2024.json', boundariesFile: 'boundaries/2024.geojson' },
    { id: '2019-notional-2024', label: '2019 notional on 2024 boundaries', resultType: 'published notional model', isNotional: true, boundarySetId: '2024', resultsFile: 'elections/2019-notional-2024.json', boundariesFile: 'boundaries/2024.geojson' },
  ],
  sources: [], boundarySets: [{ id: '2024', label: '2024 boundaries' }],
};

{
  const items = [
    file('manifest.json', currentManifest),
    file('elections/2024.json', currentRows),
    file('lab-releases/v1/2024.json', currentRows),
    file('elections/2019-notional-2024.json', notionalRows),
    file('boundaries/2024.geojson', boundaries),
  ];
  const release = makeRelease(items);
  const fetcher = responses(release, items, { 'elections/2024.json': [{ id: 'wrong', partyGroup: 'Reform UK' }] });
  const replay = await loadResearchReplay({ releaseId: release.releaseId, expectedHash: release.contentHash,
    electionId: '2024', compareId: '2019-notional-2024', baseUrl: 'https://test/data/', fetcher });
  assert.equal(replay.status, 'ready');
  assert.equal(replay.seats[0].id, 'E00000001');
  assert.equal(replay.comparisonSeats[0].partyGroup, 'Conservative');
  assert.equal(replay.election.boundarySetId, replay.comparison.boundarySetId);
  assert.deepEqual(replay.boundaries, boundaries);
}

{
  const lab = {
    schemaVersion: 1,
    datasets: {
      declared2024: { id: '2024', label: '2024 declared result', resultType: 'declared result', sourceUrl: 'https://source.test/2024', boundarySetId: '2024', resultFile: '2024.json' },
      notional2019: { id: '2019-notional-2024', label: '2019 notional on 2024 boundaries', resultType: 'published notional model', sourceUrl: 'https://source.test/notional', boundarySetId: '2024', resultFile: '2019-notional-2024.json' },
      geometry2024: { id: '2024', label: '2024 UK constituency boundaries', file: '2024-boundaries.geojson', featureCount: 650 },
    },
  };
  const items = [
    file('lab-releases/v1/manifest.json', lab),
    file('lab-releases/v1/2024.json', currentRows),
    file('lab-releases/v1/2019-notional-2024.json', notionalRows),
    file('lab-releases/v1/2024-boundaries.geojson', boundaries),
  ];
  const release = makeRelease(items);
  const replay = await loadResearchReplay({ releaseId: release.releaseId, electionId: '2024', compareId: '2019-notional-2024',
    baseUrl: 'https://test/data/', fetcher: responses(release, items) });
  assert.equal(replay.status, 'ready');
  assert.equal(replay.manifest.elections.length, 2);
  assert.equal(replay.comparison.isNotional, true);
  assert.equal(replay.seats[0].partyGroup, 'Labour');
}

{
  const missing = await loadResearchReplay({ releaseId: 'gtr-00000000000000000000', baseUrl: 'https://test/data/', fetcher: async () => new Response('', { status: 404 }) });
  assert.equal(missing.status, 'archive-unavailable');

  const items = [file('manifest.json', currentManifest)];
  const release = makeRelease(items);
  const tampered = { ...release, methods: { changed: true } };
  const invalid = await loadResearchReplay({ releaseId: release.releaseId, baseUrl: 'https://test/data/', fetcher: async (url) => (
    String(url).includes('/research-releases/') ? new Response(bytes(tampered)) : new Response('', { status: 404 })
  ) });
  assert.equal(invalid.status, 'invalid-release');
}

{
  const lab = {
    schemaVersion: 1,
    datasets: {
      declared2024: { id: '2024', label: '2024', resultType: 'declared result', boundarySetId: '2024', resultFile: '2024.json' },
      notional2019: { id: '2019-notional-2024', label: '2019 notional', resultType: 'published notional model', boundarySetId: '2024', resultFile: '2019-notional-2024.json' },
      geometry2024: { id: '2024', label: '2024 boundaries', file: '2024-boundaries.geojson', featureCount: 650 },
    },
  };
  const items = [file('lab-releases/v1/manifest.json', lab), file('lab-releases/v1/2024.json', currentRows),
    file('lab-releases/v1/2019-notional-2024.json', notionalRows), file('lab-releases/v1/2024-boundaries.geojson', boundaries)];
  const release = makeRelease(items);
  const fetcher = responses(release, items, { 'lab-releases/v1/2024.json': [{ id: 'corrupt' }] });
  const invalid = await loadResearchReplay({ releaseId: release.releaseId, electionId: '2024', compareId: '2019-notional-2024',
    baseUrl: 'https://test/data/', fetcher });
  assert.equal(invalid.status, 'invalid-data');
}

{
  const dataDirectory = new URL('../public/data/', import.meta.url);
  const pointer = JSON.parse(await readFile(new URL('research-release.json', dataDirectory), 'utf8'));
  const fetcher = async (url) => {
    const pathname = new URL(url).pathname;
    const marker = '/data/';
    const relativePath = pathname.slice(pathname.indexOf(marker) + marker.length);
    try { return new Response(await readFile(new URL(relativePath, dataDirectory))); }
    catch { return new Response('', { status: 404 }); }
  };
  const replay = await loadResearchReplay({ releaseId: pointer.releaseId, expectedHash: pointer.contentHash,
    electionId: '2024', compareId: '2019-notional-2024', baseUrl: 'https://local.test/data/', fetcher });
  assert.equal(replay.status, 'ready', replay.message);
  assert.equal(replay.seats.length, 650);
  assert.equal(replay.comparisonSeats.length, 650);
  assert.equal(replay.boundaries.features.length, 650);
  assert.equal(replay.comparison.isNotional, true);
}

console.log('Research replay checks passed (release identity, exact aliases, fallback catalogue, unavailable archive, invalid release, corrupt immutable asset and actual 650-seat 2024/2019-notional snapshot).');
