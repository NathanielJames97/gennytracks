import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { buildElectionLabPngLayout, electionLabCsvRows, historicalReplayCsvRows } from './election-lab-export.mjs';
import { pinSensitivityRuns, runElectionLabSensitivity } from './election-lab-sensitivity.mjs';
import { csvRowsToText } from './share';
import { backtestCarryForward, backtestPollToSeats } from './backtest';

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

  test('historical replay CSV cites the archived poll and exports both GB score rows', () => {
    const poll = JSON.parse(readFileSync('public/data/polls.json', 'utf8')).polls
      .find((row) => row.id === 'ipsos-2024-final');
    const options = {
      geography: 'GB',
      baselineElection: { id: '2019-notional-2024', label: '2019 notional on 2024 boundaries' },
      targetElection: { id: '2024', label: 'held-out declared 2024 result' },
    };
    const baselineRun = backtestCarryForward(data.notional.results, data.declared.results, options);
    const pollRun = backtestPollToSeats(data.notional.results, data.declared.results, poll, options);
    const exported = historicalReplayCsvRows({
      manifest: data.manifest,
      asOf: '2024-07-04',
      geography: 'GB',
      replayVersion: 'dated-poll-replay-v1',
      pollArchiveUpdatedAt: '2026-10-09',
      pollArchiveProvider: JSON.parse(readFileSync('public/data/polls.json', 'utf8')).provider,
      baselineRun,
      pollRun,
      poll,
    });
    const index = Object.fromEntries(exported.headers.map((header, position) => [header, position]));
    const csv = csvRowsToText(exported.headers, exported.rows);

    expect(exported.rows.filter((row) => row[0] === 'model-score')).toHaveLength(2);
    expect(exported.rows.every((row) => row.length === exported.headers.length)).toBe(true);
    expect(exported.rows[0][index.release_model_version]).toBe(data.manifest.modelVersion);
    expect(exported.rows[1][index.source_published_date]).toBe('2024-07-04');
    expect(exported.rows[1][index.source_level]).toBe('pollster publication and topline PDF');
    expect(exported.rows[1][index.poll_archive_license]).toBe('CC BY 4.0');
    expect(csv).toContain('https://www.ipsos.com/en-uk/labour-holds-18-point-lead-over-conservatives-final-ipsos-election-poll');
    expect(csv).toContain('sum to 101.0 after rounding');
    expect(csv).toContain('632');
  });

  test('sensitivity CSV rows pin both runs, aggregate matching, margins, hashes, and sources', () => {
    const result = runElectionLabSensitivity(data.declared.results, {
      scope: 'GB', party: 'Labour', nationalSwingPoints: 4,
      focusRegion: 'Yorkshire and The Humber', focusMultiplier: 2,
    });
    const state = {
      ...data.state,
      sensitivity: pinSensitivityRuns(result, data.manifest.releaseId, data.manifest.modelVersion),
    };
    const exported = electionLabCsvRows({ ...data, state });
    const scenarioRows = exported.rows.filter((row) => row[0] === 'regional-swing-sensitivity');
    const index = Object.fromEntries(exported.headers.map((header, position) => [header, position]));

    expect(scenarioRows).toHaveLength(632);
    expect(exported.rows.every((row) => row.length === exported.headers.length)).toBe(true);
    expect(exported.headers).toContain('comparison_reason');
    expect(scenarioRows[0][index.sensitivity_model_version]).toBe('regional-swing-sensitivity-v1');
    expect(scenarioRows[0][index.run_a_swing_pp]).toBe(4);
    expect(scenarioRows[0][index.focus_region]).toBe('Yorkshire and The Humber');
    expect(scenarioRows[0][index.aggregate_difference_pp]).toBeCloseTo(0, 6);
    expect(scenarioRows.some((row) => row[index.run_a_winner_changed] || row[index.run_b_winner_changed])).toBe(true);
    const csv = csvRowsToText(exported.headers, exported.rows);
    expect(csv).toContain('https://electionresults.parliament.uk/');
    expect(csv).toContain('2024.json:');
    expect(csv).toContain('scenario, not forecast');
  });

  test('rejects an export pin tied to another sensitivity version', () => {
    expect(() => electionLabCsvRows({
      ...data,
      state: { ...data.state, sensitivity: { releaseId: data.manifest.releaseId, baseModelVersion: data.manifest.modelVersion, modelVersion: 'future-model' } },
    })).toThrow(/sensitivity share pin does not match/i);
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
