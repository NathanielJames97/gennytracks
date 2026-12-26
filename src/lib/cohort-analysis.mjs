import { canonicalPartyName } from './parties.mjs';
import { buildComparison, regionName } from './comparison.js';

export const COHORT_METHOD = 'matched-boundary-cohort-v1';
const limit = (n, min, max) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const blank = (v) => v === '' || v === null || v === undefined;
const uniqueStrings = (v) => Array.isArray(v) && v.every((item) => typeof item === 'string' && item.length <= 150)
  ? [...new Set(v)].sort() : null;

/** All selectors apply to the same declared/notional pair. No geographic overlap is treated as a seat match. */
export function normaliseCohort(input = {}) {
  const name = String(input.name || '').trim();
  const regions = uniqueStrings(input.regions ?? []);
  const countries = uniqueStrings(input.countries ?? []);
  const winners = uniqueStrings(input.winners ?? []);
  const baselineWinners = uniqueStrings(input.baselineWinners ?? []);
  const ids = uniqueStrings(input.ids ?? []);
  const minTurnout = blank(input.minTurnout) ? null : input.minTurnout;
  const maxTurnout = blank(input.maxTurnout) ? null : input.maxTurnout;
  const maxMargin = blank(input.maxMargin) ? null : input.maxMargin;
  const outcome = input.outcome || 'all';
  if (!name || name.length > 100 || !regions || !countries || !winners || !baselineWinners || !ids
      || ids.length > 650 || !['all', 'changed', 'held'].includes(outcome)
      || (minTurnout !== null && !limit(minTurnout, 0, 1))
      || (maxTurnout !== null && !limit(maxTurnout, 0, 1))
      || (minTurnout !== null && maxTurnout !== null && minTurnout > maxTurnout)
      || (maxMargin !== null && !limit(maxMargin, 0, 1000000))) {
    throw new RangeError('Invalid cohort definition.');
  }
  return { name, regions, countries, winners: winners.map(canonicalPartyName),
    baselineWinners: baselineWinners.map(canonicalPartyName), ids, outcome, minTurnout, maxTurnout, maxMargin };
}
function contains(values, value) { return !values.length || values.includes(value); }
export function selectCohort(pairs, definition) {
  const c = normaliseCohort(definition);
  const rows = pairs.filter(({ current, previous, changed }) =>
    contains(c.regions, regionName(current))
    && contains(c.countries, current.country)
    && contains(c.winners, canonicalPartyName(current.partyGroup))
    && contains(c.baselineWinners, canonicalPartyName(previous.partyGroup))
    && contains(c.ids, current.id)
    && (c.outcome === 'all' || (c.outcome === 'changed') === changed)
    && (c.maxMargin === null || (Number.isFinite(current.majority) && current.majority <= c.maxMargin))
    && (c.minTurnout === null || (Number.isFinite(current.turnout) && current.turnout >= c.minTurnout))
    && (c.maxTurnout === null || (Number.isFinite(current.turnout) && current.turnout <= c.maxTurnout)));
  return { definition: c, rows };
}

const average = (values) => {
  const observed = values.filter(Number.isFinite);
  return { value: observed.length ? observed.reduce((sum, n) => sum + n, 0) / observed.length : null, count: observed.length };
};
function summarize(rows, election, baseline) {
  const model = buildComparison(rows.map(p => p.current), rows.map(p => p.previous), election, baseline);
  const count = rows.length, changed = rows.filter(p => p.changed).length;
  return {
    count, changed, changeRate: count ? changed / count : null,
    selectedTurnout: average(rows.map(p => p.current.turnout)),
    baselineTurnout: average(rows.map(p => p.previous.turnout)),
    turnoutChange: model.turnout,
    majorityChange: model.majority,
    selectedMajority: average(rows.map(p => p.current.majority)),
    baselineMajority: average(rows.map(p => p.previous.majority)),
    parties: model.parties,
  };
}

export function compareCohorts({ election, baseline, pairs, a, b, release }) {
  if (!election?.boundarySetId || election.boundarySetId !== baseline?.boundarySetId) {
    throw new RangeError('Cohorts require two elections on the same boundary set.');
  }
  if (!Array.isArray(pairs) || new Set(pairs.map(p => p.current.id)).size !== pairs.length
      || pairs.some(p => p.current.id !== p.previous.id)) throw new RangeError('Invalid matched seats.');
  const left = selectCohort(pairs, a), right = selectCohort(pairs, b);
  const leftIds = new Set(left.rows.map(p => p.current.id));
  return {
    method: COHORT_METHOD, election, baseline, release: release || null, universe: pairs.length,
    overlap: right.rows.filter(p => leftIds.has(p.current.id)).length,
    a: { ...left, summary: summarize(left.rows, election, baseline) },
    b: { ...right, summary: summarize(right.rows, election, baseline) },
  };
}
const cell = (v) => {
  const value = String(v ?? '');
  const safe = typeof v !== 'number' && /^\s*[=+@\-]|^[\t\r]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
};
const csv = (rows) => rows.map(row => row.map(cell).join(',')).join('\r\n');
const points = n => Number.isFinite(n) ? n * 100 : null;
export function cohortToCsv(report) {
  const { election, baseline, release, a, b, universe, overlap } = report;
  if (!release?.releaseId || !release?.contentHash) throw new RangeError('Verified research release required.');
  const rows = [['method', 'data_release', 'data_hash', 'selected_election', 'baseline_election',
    'selected_type', 'baseline_type', 'boundary_set', 'selected_source', 'baseline_source', 'matched_universe',
    'overlap', 'cohort', 'definition', 'seat_code', 'constituency', 'country', 'region', 'selected_winner',
    'baseline_winner', 'winner_changed', 'selected_majority', 'baseline_majority', 'selected_turnout_pct',
    'baseline_turnout_pct', 'turnout_delta_pp']];
  for (const cohort of [a, b]) {
    const prefix = [report.method, release.releaseId, release.contentHash, election.id, baseline.id,
      election.isNotional ? 'notional' : 'declared', baseline.isNotional ? 'notional' : 'declared',
      election.boundarySetId, election.sourceUrl, baseline.sourceUrl, universe, overlap,
      cohort.definition.name, JSON.stringify(cohort.definition)];
    for (const p of cohort.rows) rows.push([...prefix, p.current.id, p.current.name, p.current.country,
      regionName(p.current), p.current.partyGroup, p.previous.partyGroup, p.changed, p.current.majority,
      p.previous.majority, points(p.current.turnout), points(p.previous.turnout), points(p.turnoutDelta)]);
    // Preserve the empty definition in the export without inventing a seat.
    if (!cohort.rows.length) rows.push([...prefix, ...Array(12).fill(null)]);
  }
  return csv(rows);
}
