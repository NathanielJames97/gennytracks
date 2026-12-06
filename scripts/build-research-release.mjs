import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeResearchRelease, sameReleaseManifest } from './research-release-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'public', 'data');
const RELEASE_DIR = join(DATA_DIR, 'research-releases');
const POINTER_PATH = join(DATA_DIR, 'research-release.json');

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (path === RELEASE_DIR) return [];
      return walk(path);
    }
    if (path === POINTER_PATH) return [];
    return [path];
  }).sort((a, b) => relative(DATA_DIR, a).localeCompare(relative(DATA_DIR, b), 'en'));
}

const dataCatalogue = JSON.parse(readFileSync(join(DATA_DIR, 'manifest.json'), 'utf8'));
const files = walk(DATA_DIR).map((path) => {
  const bytes = readFileSync(path);
  return {
    path: relative(DATA_DIR, path).replaceAll('\\', '/'),
    bytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
});
const release = makeResearchRelease(files, dataCatalogue);
const manifestPath = `research-releases/${release.releaseId}.json`;
const releasePath = join(DATA_DIR, manifestPath);
const encoded = `${JSON.stringify(release, null, 2)}\n`;
mkdirSync(RELEASE_DIR, { recursive: true });
if (existsSync(releasePath)) {
  const existing = readFileSync(releasePath, 'utf8');
  if (!sameReleaseManifest(existing, encoded)) throw new Error(`Immutable release ${release.releaseId} already exists with different content.`);
} else {
  writeFileSync(releasePath, encoded, { flag: 'wx' });
}
const pointer = {
  schemaVersion: 1,
  releaseId: release.releaseId,
  contentHash: release.contentHash,
  manifestPath,
};
writeFileSync(POINTER_PATH, `${JSON.stringify(pointer, null, 2)}\n`);
console.log(`Research data release ${release.releaseId}: ${files.length} input files hashed; ${manifestPath}`);
