import { describe, expect, test } from 'vitest';
import { makeResearchRelease, sameReleaseManifest } from './research-release-lib.mjs';

const catalogue = { schemaVersion: 1, updatedAt: '2026-12-03', sources: [{ id: 'source', name: 'Source', license: 'OGL' }], boundarySets: [{ id: '2024', seats: 650 }] };

describe('immutable research release manifest', () => {
  test('sorts inputs and derives the same release ID for the same hashes and methods', () => {
    const files = [
      { path: 'b.json', bytes: 2, sha256: 'B'.repeat(64) },
      { path: 'a.json', bytes: 1, sha256: 'A'.repeat(64) },
    ];
    const first = makeResearchRelease(files, catalogue);
    const second = makeResearchRelease(files.slice().reverse(), catalogue);
    expect(first).toEqual(second);
    expect(first.files.map((item) => item.path)).toEqual(['a.json', 'b.json']);
    expect(first.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(first.releaseId).toBe(`gtr-${first.contentHash.slice(0, 20)}`);
    expect(first.methods.discovery).toBe('release-seeded-national-discovery-v2');
  });

  test('any input, catalogue or method change produces a different release', () => {
    const base = makeResearchRelease([{ path: 'a.json', bytes: 1, sha256: 'a'.repeat(64) }], catalogue);
    const changedFile = makeResearchRelease([{ path: 'a.json', bytes: 1, sha256: 'b'.repeat(64) }], catalogue);
    const changedSource = makeResearchRelease([{ path: 'a.json', bytes: 1, sha256: 'a'.repeat(64) }], { ...catalogue, updatedAt: '2026-12-04' });
    expect(changedFile.releaseId).not.toBe(base.releaseId);
    expect(changedSource.releaseId).not.toBe(base.releaseId);
  });

  test('recognizes the same immutable JSON when Windows checks out CRLF line endings', () => {
    const release = makeResearchRelease([], catalogue);
    const encoded = `${JSON.stringify(release, null, 2)}\n`;
    expect(sameReleaseManifest(encoded.replace(/\n/g, '\r\n'), encoded)).toBe(true);
    expect(sameReleaseManifest(encoded.replace('schemaVersion', 'schema-version'), encoded)).toBe(false);
  });
});
