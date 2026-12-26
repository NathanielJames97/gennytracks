const RELEASE_ID = /^gtr-[a-f0-9]{20}$/;
const SHA256 = /^[a-f0-9]{64}$/;

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function sha256(bytes) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function safeReleasePath(path) {
  return typeof path === 'string' && path.length > 0 && !path.startsWith('/')
    && !path.includes('\\') && !path.split('/').some((part) => !part || part === '.' || part === '..');
}

function isValidRelease(release, releaseId, expectedHash) {
  if (!release || release.schemaVersion !== 1 || !Array.isArray(release.files)
    || !SHA256.test(release.contentHash || '') || release.releaseId !== releaseId
    || (expectedHash && release.contentHash !== expectedHash)) return false;
  const content = { ...release };
  delete content.contentHash;
  delete content.releaseId;
  return content;
}

async function readResponseJson(response) {
  const bytes = await response.arrayBuffer();
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** Load and verify one immutable release; this function never consults the active pointer. */
export async function loadVerifiedResearchRelease({ releaseId, expectedHash = null, baseUrl, fetcher = fetch }) {
  if (!RELEASE_ID.test(releaseId || '') || (expectedHash && !SHA256.test(expectedHash))) {
    return { status: 'invalid-release', message: 'The pinned release identity is malformed.' };
  }
  let response;
  try {
    response = await fetcher(`${baseUrl}research-releases/${releaseId}.json`);
  } catch {
    return { status: 'archive-unavailable', message: `The archive manifest for ${releaseId} could not be reached.` };
  }
  if (!response.ok) return { status: 'archive-unavailable', message: `The archive manifest for ${releaseId} is not available here (HTTP ${response.status}).` };

  let release;
  try { release = await readResponseJson(response); } catch {
    return { status: 'invalid-release', message: 'The archived release manifest is not valid JSON.' };
  }
  const content = isValidRelease(release, releaseId, expectedHash);
  if (!content) return { status: 'invalid-release', message: 'The archived release identity or pinned SHA-256 does not match.' };
  const actualHash = await sha256(new TextEncoder().encode(canonicalJson(content)));
  if (actualHash !== release.contentHash || releaseId !== `gtr-${actualHash.slice(0, 20)}`) {
    return { status: 'invalid-release', message: 'The archived release manifest failed its content hash check.' };
  }
  const paths = new Set();
  for (const file of release.files) {
    if (!file || !safeReleasePath(file.path) || !Number.isSafeInteger(file.bytes) || file.bytes < 0
      || !SHA256.test(file.sha256 || '') || paths.has(file.path)) {
      return { status: 'invalid-release', message: 'The archived release file index is malformed.' };
    }
    paths.add(file.path);
  }
  return { status: 'ready', release };
}

/** Resolve a released input through a byte-identical path recorded in that same release. */
export async function readVerifiedResearchAsset({ release, path, baseUrl, fetcher = fetch }) {
  if (!safeReleasePath(path)) return { status: 'invalid-data', message: 'The requested archive path is malformed.' };
  const entry = release.files.find((file) => file.path === path);
  if (!entry) return { status: 'archive-unavailable', message: `The pinned release does not contain ${path}.` };
  const aliases = release.files.filter((file) => file.sha256 === entry.sha256 && file.bytes === entry.bytes)
    .sort((a, b) => {
      const immutable = (file) => /^(lab-releases|research-archives)\//.test(file.path) ? 0 : 1;
      return immutable(a) - immutable(b) || a.path.localeCompare(b.path, 'en');
    });
  let verified = null;
  let corruptImmutable = null;
  for (const alias of aliases) {
    let response;
    try { response = await fetcher(`${baseUrl}${alias.path}`); } catch { continue; }
    if (!response.ok) continue;
    let bytes;
    try { bytes = await response.arrayBuffer(); } catch { continue; }
    if (bytes.byteLength === alias.bytes && await sha256(bytes) === alias.sha256) {
      verified = { path: alias.path, bytes };
      break;
    }
    if (/^(lab-releases|research-archives)\//.test(alias.path)) corruptImmutable = alias.path;
  }
  if (!verified) {
    return corruptImmutable
      ? { status: 'invalid-data', message: `The immutable archive asset ${corruptImmutable} failed its recorded byte hash.` }
      : { status: 'archive-unavailable', message: `No byte-identical archived copy of ${path} is available.` };
  }
  try {
    return { status: 'ready', path: verified.path, data: JSON.parse(new TextDecoder().decode(verified.bytes)) };
  } catch {
    return { status: 'invalid-data', message: `The verified archive asset ${verified.path} is not valid JSON.` };
  }
}

function labElectionDescriptor(dataset, boundariesFile) {
  return {
    id: dataset.id,
    year: String(dataset.id).slice(0, 4),
    label: dataset.label,
    resultType: dataset.resultType,
    isNotional: dataset.resultType !== 'declared result',
    sourceUrl: dataset.sourceUrl,
    sourceLicense: dataset.sourceLicense,
    sourceId: dataset.sourceId,
    boundarySetId: dataset.boundarySetId,
    boundaryLabel: '2024 UK Parliament constituency boundaries',
    boundariesFile,
    resultsFile: `lab-releases/v1/${dataset.resultFile}`,
  };
}

function labManifestAsAppManifest(lab, release) {
  const geometry = lab.datasets?.geometry2024;
  const declared = lab.datasets?.declared2024;
  const notional = lab.datasets?.notional2019;
  if (!geometry || !declared || !notional) return null;
  const boundariesFile = `lab-releases/v1/${geometry.file}`;
  return {
    schemaVersion: 1,
    defaultElection: declared.id,
    elections: [labElectionDescriptor(declared, boundariesFile), labElectionDescriptor(notional, boundariesFile)],
    sources: (release.dataCatalogue?.sources || []).map((source) => ({
      id: source.id, name: source.name, url: source.url, license: source.licence,
      attribution: source.attribution, coverage: source.coverage,
    })),
    boundarySets: release.dataCatalogue?.boundarySets || [{
      id: geometry.id, label: geometry.label, featureCount: geometry.featureCount,
    }],
  };
}

async function loadElectionBundle(release, manifest, electionId, baseUrl, fetcher, loadBoundaries = true) {
  const descriptor = manifest.elections?.find((item) => item.id === electionId);
  if (!descriptor) return { status: 'archive-unavailable', message: `Election ${electionId} is not described in this archived release.` };
  const results = await readVerifiedResearchAsset({ release, path: descriptor.resultsFile, baseUrl, fetcher });
  if (results.status !== 'ready') return results;
  const rows = Array.isArray(results.data) ? results.data
    : results.data?.schemaVersion === 1 && Array.isArray(results.data.results) ? results.data.results : null;
  if (!rows?.length) return { status: 'invalid-data', message: `The verified ${electionId} results do not contain a usable result table.` };
  let boundaries = null;
  if (loadBoundaries && descriptor.boundariesFile) {
    const loaded = await readVerifiedResearchAsset({ release, path: descriptor.boundariesFile, baseUrl, fetcher });
    if (loaded.status !== 'ready') return loaded;
    if (loaded.data?.type !== 'FeatureCollection' || !Array.isArray(loaded.data.features)) {
      return { status: 'invalid-data', message: `The verified boundary asset for ${electionId} is not a GeoJSON FeatureCollection.` };
    }
    boundaries = loaded.data;
  }
  let summary = null;
  if (descriptor.summaryFile && release.files.some((file) => file.path === descriptor.summaryFile)) {
    const loaded = await readVerifiedResearchAsset({ release, path: descriptor.summaryFile, baseUrl, fetcher });
    if (loaded.status === 'ready') summary = loaded.data;
    else if (loaded.status === 'invalid-data') return loaded;
  }
  return { status: 'ready', descriptor, results: rows, boundaries, summary };
}

/** Replay a Compare or Discovery route from the exact pinned release. */
export async function loadResearchReplay({ releaseId, expectedHash = null, electionId = '2024', compareId = null, baseUrl, fetcher = fetch, loadBoundaries = true }) {
  const releaseResult = await loadVerifiedResearchRelease({ releaseId, expectedHash, baseUrl, fetcher });
  if (releaseResult.status !== 'ready') return releaseResult;
  const { release } = releaseResult;
  let manifest = null;
  const appManifest = await readVerifiedResearchAsset({ release, path: 'manifest.json', baseUrl, fetcher });
  if (appManifest.status === 'ready') {
    if (!Array.isArray(appManifest.data.elections)) return { status: 'invalid-data', message: 'The verified election catalogue has no election index.' };
    manifest = appManifest.data;
  } else if (appManifest.status === 'invalid-data') return appManifest;
  else {
    const lab = await readVerifiedResearchAsset({ release, path: 'lab-releases/v1/manifest.json', baseUrl, fetcher });
    if (lab.status !== 'ready') return { status: lab.status, message: `The release has no preserved election catalogue. ${lab.message}` };
    if (lab.data?.schemaVersion !== 1 || !lab.data.datasets) return { status: 'invalid-data', message: 'The verified Lab catalogue has an unsupported structure.' };
    manifest = labManifestAsAppManifest(lab.data, release);
    if (!manifest) return { status: 'invalid-data', message: 'The archived election catalogue is missing its declared-result or notional dataset.' };
  }

  const primary = await loadElectionBundle(release, manifest, electionId, baseUrl, fetcher, loadBoundaries);
  if (primary.status !== 'ready') return primary;
  let comparison = null;
  if (compareId) {
    const loaded = await loadElectionBundle(release, manifest, compareId, baseUrl, fetcher, loadBoundaries);
    if (loaded.status !== 'ready') return loaded;
    comparison = loaded;
  }
  return {
    status: 'ready', release, manifest,
    election: primary.descriptor, seats: primary.results, summary: primary.summary, boundaries: primary.boundaries,
    comparison: comparison?.descriptor || null, comparisonSeats: comparison?.results || null,
    comparisonBoundaries: comparison?.boundaries || null,
  };
}
