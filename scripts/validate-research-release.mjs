import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson } from './research-release-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'public', 'data');
const pointer = JSON.parse(readFileSync(join(DATA_DIR, 'research-release.json'), 'utf8'));
if (!/^research-releases\/gtr-[a-f0-9]{20}\.json$/.test(pointer.manifestPath || '')) {
  throw new Error('The active release pointer has an invalid manifest path.');
}
const manifestPath = resolve(DATA_DIR, pointer.manifestPath);
if (!manifestPath.startsWith(resolve(DATA_DIR) + sep)) throw new Error('The active manifest escapes the data directory.');
const release = JSON.parse(readFileSync(manifestPath, 'utf8'));
const { releaseId, contentHash, ...content } = release;
const calculatedHash = createHash('sha256').update(canonicalJson(content), 'utf8').digest('hex');
if (calculatedHash !== contentHash || releaseId !== `gtr-${calculatedHash.slice(0, 20)}`
  || pointer.releaseId !== releaseId || pointer.contentHash !== contentHash) {
  throw new Error('The research release ID, pointer, or manifest content hash does not reconcile.');
}
for (const file of release.files) {
  const path = resolve(DATA_DIR, file.path);
  if (!path.startsWith(resolve(DATA_DIR) + sep)) throw new Error(`Invalid released path: ${file.path}`);
  const bytes = readFileSync(path);
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (bytes.byteLength !== file.bytes || hash !== file.sha256) throw new Error(`Released file verification failed: ${file.path}`);
}
console.log(`Research release ${releaseId} verified: ${release.files.length} files; ${contentHash}`);
