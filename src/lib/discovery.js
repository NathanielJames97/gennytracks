export const DISCOVERY_HISTORY_KEY = 'gennytracks-discovery-history-v1';
export const DISCOVERY_TRAIL_KEY = 'gennytracks-discovery-trail-v1';
export const DISCOVERY_SOURCE = Object.freeze({
  label: 'House of Commons Library, CBP-10009',
  url: 'https://commonslibrary.parliament.uk/research-briefings/cbp-10009/',
  licence: 'Open Parliament Licence v3.0',
  boundarySetId: '2024',
});

const metrics = Object.freeze({
  smallestMajority: {
    id: 'smallest-majority',
    prompt: 'Which constituency had the smallest reported winning majority in 2024?',
    getValue: (seat) => Number.isFinite(seat.majority) && seat.majority >= 0 ? seat.majority : null,
    compare: (a, b) => a - b,
    format: (value) => `${new Intl.NumberFormat('en-GB').format(value)} votes`,
    explanation: (seat) => `The published majority is ${new Intl.NumberFormat('en-GB').format(seat.majority)} votes: the winning candidate's lead over the runner-up. It is a count of votes, not a percentage of the electorate.`,
  },
  highestTurnout: {
    id: 'highest-turnout',
    prompt: 'Which constituency had the highest reported turnout in 2024?',
    getValue: (seat) => Number.isFinite(seat.turnout) && seat.turnout >= 0 && seat.turnout <= 1
      && Number.isSafeInteger(seat.electorate) && seat.electorate > 0 ? seat.turnout : null,
    compare: (a, b) => b - a,
    format: (value) => `${(value * 100).toFixed(1)}% of the electorate`,
    explanation: (seat) => `Turnout is reported as ${(seat.turnout * 100).toFixed(1)}% of an electorate of ${new Intl.NumberFormat('en-GB').format(seat.electorate)}. The source-reported percentage is used; missing turnout or electorate values are excluded.`,
  },
});

const UK_NATIONS = Object.freeze(['England', 'Scotland', 'Wales', 'Northern Ireland']);

function stableHash(value) {
  let hash = 2166136261;
  for (const character of String(value)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function validSeat(seat, metric) {
  return Boolean(seat?.id && seat?.name && seat?.boundarySetId === '2024'
    && UK_NATIONS.includes(seat.country) && metric.getValue(seat) !== null
    && seat.isNotional !== true && seat.resultType !== 'notional');
}

function selectCrossNationOptions(seats, metric, seed) {
  const pools = UK_NATIONS.map((country) => ({
    country,
    options: (seats || []).filter((seat) => seat.country === country && validSeat(seat, metric))
      .map((seat) => ({ seat, value: metric.getValue(seat), order: stableHash(`${seed}|${country}|${seat.id}`) }))
      .sort((a, b) => a.order - b.order || String(a.seat.id).localeCompare(String(b.seat.id))),
  })).filter((pool) => pool.options.length);
  if (pools.length < 3) return [];

  const chosen = [];
  function chooseNation(index) {
    if (index === pools.length) return true;
    for (const candidate of pools[index].options) {
      if (chosen.some((row) => row.value === candidate.value)) continue;
      chosen.push(candidate);
      if (chooseNation(index + 1)) return true;
      chosen.pop();
    }
    return false;
  }

  return chooseNation(0) ? chosen : [];
}

function challengeOption(row, metric) {
  const seat = row.seat;
  return {
    id: seat.id,
    name: seat.name,
    country: seat.country || null,
    region: seat.region || null,
    boundarySetId: seat.boundarySetId || null,
    party: seat.partyGroup || seat.party || null,
    majority: Number.isFinite(seat.majority) ? seat.majority : null,
    turnout: Number.isFinite(seat.turnout) ? seat.turnout : null,
    electorate: Number.isSafeInteger(seat.electorate) ? seat.electorate : null,
    validVotes: Number.isSafeInteger(seat.validVotes) ? seat.validVotes : null,
    invalidVotes: Number.isSafeInteger(seat.invalidVotes) ? seat.invalidVotes : null,
    value: row.value,
    valueLabel: metric.format(row.value),
  };
}

/**
 * Build a deterministic national quiz round from declared 2024 results.
 * Each option comes from a different UK nation with a reported, unique value.
 */
export function makeDiscoveryChallenge(seats, date, releaseId) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw new Error('A UTC challenge date is required.');
  if (new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error('A valid UTC challenge date is required.');
  if (!releaseId || typeof releaseId !== 'string') throw new Error('A pinned data release ID is required.');
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
  const metric = metrics[Math.abs(day) % 2 === 0 ? 'smallestMajority' : 'highestTurnout'];
  const rows = selectCrossNationOptions(seats || [], metric, `${releaseId}|${date}|${metric.id}`);
  if (rows.length < 3) return null;
  const answer = [...rows].sort((a, b) => metric.compare(a.value, b.value))[0];
  const options = rows.map((row) => challengeOption(row, metric));
  const includedCountries = options.map((option) => option.country);
  const excludedCountries = UK_NATIONS.filter((country) => !includedCountries.includes(country));
  const metricLabel = metric.id === 'smallest-majority' ? 'smallest reported winning majority' : 'highest reported turnout';
  return {
    schemaVersion: 1,
    methodVersion: 'release-seeded-national-discovery-v2',
    id: `${releaseId}:${date}:${metric.id}:national`,
    date,
    releaseId,
    electionId: '2024',
    resultType: 'declared result',
    boundarySetId: '2024',
    source: DISCOVERY_SOURCE,
    metricId: metric.id,
    prompt: `Which constituency had the ${metricLabel} among these ${options.length} seats, one from each represented UK nation?`,
    coverage: {
      geography: 'UK Westminster constituency results',
      countries: includedCountries,
      excludedCountries,
      fullUkNationCoverage: excludedCountries.length === 0,
    },
    options,
    answerId: answer.seat.id,
    explanation: metric.explanation(answer.seat),
    missingPolicy: 'Seats missing the requested published value, outside the 2024 boundary set, or from a nation without eligible data are skipped, not assigned zero.',
  };
}

const HULL_SEATS = Object.freeze([
  ['E14001313', 'Kingston upon Hull East'],
  ['E14001314', 'Kingston upon Hull North and Cottingham'],
  ['E14001315', 'Kingston upon Hull West and Haltemprice'],
  ['E14001087', 'Beverley and Holderness'],
  ['E14001127', 'Bridlington and The Wolds'],
  ['E14001250', 'Goole and Pocklington'],
]);

function resultRows(bundle) {
  return Array.isArray(bundle) ? bundle : Array.isArray(bundle?.results) ? bundle.results : [];
}

/** Resolve the named Hull and East Yorkshire case on identical 2024 boundaries. */
export function makeHullTrailEvidence(currentBundle, notionalBundle) {
  const current = new Map(resultRows(currentBundle).map((seat) => [seat.id || seat.gss || seat.areaCode, seat]));
  const baseline = new Map(resultRows(notionalBundle).map((seat) => [seat.id || seat.gss || seat.areaCode, seat]));
  return HULL_SEATS.map(([id, expectedName]) => {
    const now = current.get(id);
    const before = baseline.get(id);
    if (!now || !before || now.boundarySetId && before.boundarySetId && now.boundarySetId !== before.boundarySetId) return null;
    if (typeof now.partyGroup !== 'string' || typeof before.partyGroup !== 'string') return null;
    return {
      id,
      name: now.name || expectedName,
      expectedName,
      baselineWinner: before.partyGroup,
      selectedWinner: now.partyGroup,
      changed: before.partyGroup !== now.partyGroup,
      baselineMajority: Number.isFinite(before.majority) ? before.majority : null,
      selectedMajority: Number.isFinite(now.majority) ? now.majority : null,
      baselineTurnout: Number.isFinite(before.turnout) ? before.turnout : null,
      selectedTurnout: Number.isFinite(now.turnout) ? now.turnout : null,
      boundarySetId: '2024',
      baselineType: 'published notional model',
      selectedType: 'declared result',
    };
  }).filter(Boolean);
}

/** One real, seeded seat from each geography beyond East Yorkshire. */
export function makeRegionalTrailOptions(seats, date, releaseId) {
  const groups = [
    { id: 'england-other', label: 'England outside Yorkshire and The Humber', test: (seat) => seat.country === 'England' && seat.region !== 'Yorkshire and The Humber' && seat.region !== 'Yorkshire and the Humber' },
    { id: 'scotland', label: 'Scotland', test: (seat) => seat.country === 'Scotland' },
    { id: 'wales', label: 'Wales', test: (seat) => seat.country === 'Wales' },
    { id: 'northern-ireland', label: 'Northern Ireland', test: (seat) => seat.country === 'Northern Ireland' },
  ];
  const output = [];
  const seenMargins = new Set();
  for (const group of groups) {
    const pool = (seats || []).filter((seat) => group.test(seat) && Number.isFinite(seat.majority) && seat.majority >= 0
      && seat.isNotional !== true && seat.resultType !== 'notional');
    if (!pool.length) continue;
    const ranked = pool.slice().sort((a, b) => stableHash(`${releaseId}|${date}|${group.id}|${a.id}`)
      - stableHash(`${releaseId}|${date}|${group.id}|${b.id}`) || String(a.id).localeCompare(String(b.id)));
    const selected = ranked.find((seat) => !seenMargins.has(seat.majority));
    if (!selected) continue;
    seenMargins.add(selected.majority);
    output.push({
      id: selected.id, name: selected.name, country: selected.country || null,
      region: selected.region || null, majority: selected.majority,
      party: selected.partyGroup || selected.party || null, group: group.label,
      turnout: Number.isFinite(selected.turnout) ? selected.turnout : null,
      electorate: Number.isSafeInteger(selected.electorate) ? selected.electorate : null,
      validVotes: Number.isSafeInteger(selected.validVotes) ? selected.validVotes : null,
    });
  }
  return output;
}

export function readDiscoveryHistory(storage) {
  try {
    const target = storage || globalThis.localStorage;
    const rows = JSON.parse(target?.getItem(DISCOVERY_HISTORY_KEY) || '[]');
    return Array.isArray(rows) ? rows.filter((row) => row && row.schemaVersion === 1 && row.id && Array.isArray(row.options)).slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function saveDiscoveryAttempt(round, selectedId, storage, completedAt = new Date().toISOString()) {
  if (!round || !round.id || !round.options?.some((option) => option.id === selectedId)) return readDiscoveryHistory(storage);
  const answer = {
    ...round,
    selectedId,
    correct: selectedId === round.answerId,
    completedAt,
  };
  const rows = readDiscoveryHistory(storage).filter((item) => item.id !== round.id);
  const next = [answer, ...rows].slice(0, 50);
  try { (storage || globalThis.localStorage)?.setItem(DISCOVERY_HISTORY_KEY, JSON.stringify(next)); } catch { /* the round still works without browser storage */ }
  return next;
}

export function readDiscoveryTrailProgress(storage) {
  try {
    const target = storage || globalThis.localStorage;
    const value = JSON.parse(target?.getItem(DISCOVERY_TRAIL_KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export function saveDiscoveryTrailProgress(releaseId, date, progress, storage, updatedAt = new Date().toISOString()) {
  if (!releaseId || !date || !progress || typeof progress !== 'object') return readDiscoveryTrailProgress(storage);
  const key = `${releaseId}:${date}`;
  const records = readDiscoveryTrailProgress(storage);
  const next = {
    ...records,
    [key]: {
      schemaVersion: 1,
      releaseId,
      date,
      hullGuess: typeof progress.hullGuess === 'string' ? progress.hullGuess : '',
      hullRevealed: Boolean(progress.hullRevealed),
      regionalGuess: typeof progress.regionalGuess === 'string' ? progress.regionalGuess : '',
      regionalRevealed: Boolean(progress.regionalRevealed),
      updatedAt,
    },
  };
  const keep = Object.entries(next).sort((a, b) => String(b[1]?.updatedAt || '').localeCompare(String(a[1]?.updatedAt || ''))).slice(0, 30);
  const limited = Object.fromEntries(keep);
  try { (storage || globalThis.localStorage)?.setItem(DISCOVERY_TRAIL_KEY, JSON.stringify(limited)); } catch { /* trail questions remain usable without browser storage */ }
  return limited;
}
