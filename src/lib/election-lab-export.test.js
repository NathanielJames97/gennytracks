import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { buildElectionLabPngLayout, electionLabCsvRows } from './election-lab-export.mjs';
import { csvRowsToText } from './share';

const releaseDir = join(process.cwd(), 'public', 'data', 'lab-releases', 'v1');
const data = {
  manifest: JSON.parse(readFileSync(join(releaseDir, 'manifest.json'), 'utf8')),
  declared: JSON.parse(readFileSync(join(releaseDir, '2024.json'), 'utf8')),
  notional: JSON.parse(readFileSync(join(releaseDir, '2019-notional-2024.json'), 'utf8')),
  state: { region: 'UK' },
};

describe('Election Lab exports', () => {
  test('CSV rows pin the release, model, assumptions, source links and file hashes', () => {
    const { headers, rows, metadata } = electionLabCsvRows(data);
    expect(headers).toContain('model_version');
    expect(rows.some((row) => row[0] === 'national-fptp-vs-regional-dhondt')).toBe(true);
    expect(rows.some((row) => row[0] === 'regional-list-allocation')).toBe(true);
    expect(rows.some((row) => row[0] === 'same-boundary-2019-notional-vs-2024-declared')).toBe(true);
    expect(metadata.artifactHashes).toContain('2024.json:');
    expect(metadata.sourceUrls).toContain('https://electionresults.parliament.uk/');
    expect(metadata.assumptions).toContain('Northern Ireland');
  });

  test('CSV cells retain formula-injection protection', () => {
    expect(csvRowsToText(['name'], [['=1+1']])).toBe('"name"\r\n"\'=1+1"');
  });

  test('PNG layout includes methods, attributions, and the same-boundary bridge', () => {
    const layout = buildElectionLabPngLayout(data);
    expect(layout.title).toBe('UK Election Lab');
    expect(layout.release).toBe(data.manifest.releaseId);
    expect(layout.nationalRows.length).toBeGreaterThan(0);
    expect(layout.regionRows).toHaveLength(12);
    expect(layout.bridgeRows.length).toBeGreaterThan(0);
    expect(layout.attributions.join(' ')).toContain('Open Parliament Licence');
    expect(layout.sourceLines.join(' ')).toContain('automatic-knowledge.com');
  });
});
