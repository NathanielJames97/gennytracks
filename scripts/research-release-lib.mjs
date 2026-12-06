import { createHash } from 'node:crypto';
import { RESEARCH_METHODS } from '../src/lib/research-methods.mjs';

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sameReleaseManifest(existingText, expectedText) {
  const normalize = (text) => String(text).replace(/\r\n/g, '\n');
  return normalize(existingText) === normalize(expectedText);
}

export function makeResearchRelease(files, dataCatalogue) {
  const normalizedFiles = [...files].map((file) => ({
    path: String(file.path).replaceAll('\\', '/'),
    bytes: file.bytes,
    sha256: String(file.sha256).toLowerCase(),
  })).sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const content = {
    schemaVersion: 1,
    dataCatalogue: {
      schemaVersion: dataCatalogue?.schemaVersion ?? null,
      updatedAt: dataCatalogue?.updatedAt ?? null,
      sources: (dataCatalogue?.sources || []).map((source) => ({
        id: source.id || null,
        name: source.name || null,
        url: source.url || null,
        licence: source.license || null,
        attribution: source.attribution || null,
        coverage: source.coverage || null,
      })),
      boundarySets: dataCatalogue?.boundarySets || [],
    },
    methods: RESEARCH_METHODS,
    files: normalizedFiles,
  };
  const contentHash = createHash('sha256').update(canonicalJson(content), 'utf8').digest('hex');
  return { ...content, contentHash, releaseId: `gtr-${contentHash.slice(0, 20)}` };
}
