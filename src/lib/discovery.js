import { RESEARCH_METHODS } from './research-methods.mjs';

export const DISCOVERY_HISTORY_KEY = 'gennytracks-discovery-history-v1';
export const DISCOVERY_TRAIL_KEY = 'gennytracks-discovery-trail-v1';
export const CLASSROOM_DISCOVERY_METHOD = RESEARCH_METHODS.classroom;
export const CLASSROOM_SESSION_METHOD = 'classroom-seminar-sequence-50m-v1';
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
  largestMajority: {
    id: 'largest-majority',
    prompt: 'Which constituency had the largest reported winning majority?',
    getValue: (seat) => Number.isFinite(seat.majority) && seat.majority >= 0 ? seat.majority : null,
    compare: (a, b) => b - a,
    format: (value) => `${new Intl.NumberFormat('en-GB').format(value)} votes`,
    explanation: (seat) => `The published majority is ${new Intl.NumberFormat('en-GB').format(seat.majority)} votes: the winning candidate's lead over the runner-up. It is a count of votes, not a percentage of the electorate.`,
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

/** Build a deterministic, assignable three-seat exercise from the same released results. */
export function makeClassroomExercise(seats, date, releaseId, { scope = 'UK', metricId = 'smallest-majority' } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))
    || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw new Error('A valid UTC classroom date is required.');
  }
  if (!releaseId || typeof releaseId !== 'string') throw new Error('A pinned data release ID is required.');
  const metric = Object.values(metrics).find((candidate) => candidate.id === metricId);
  const allowedScopes = ['UK', 'GB', ...UK_NATIONS];
  if (!metric || !allowedScopes.includes(scope)) throw new Error('Choose a supported classroom scope and question.');
  const countries = scope === 'UK' ? UK_NATIONS
    : scope === 'GB' ? UK_NATIONS.filter((country) => country !== 'Northern Ireland') : [scope];
  const pools = countries.map((country) => ({
    country,
    rows: (seats || []).filter((seat) => seat.country === country && validSeat(seat, metric))
      .map((seat) => ({ seat, value: metric.getValue(seat), order: stableHash(`${releaseId}|${date}|classroom|${scope}|${metricId}|${seat.id}`) }))
      .sort((a, b) => a.order - b.order || String(a.seat.id).localeCompare(String(b.seat.id))),
  })).filter((pool) => pool.rows.length);
  const chosen = [];
  if (scope === 'UK' || scope === 'GB') {
    const groups = [];
    for (let first = 0; first < pools.length; first += 1) {
      for (let second = first + 1; second < pools.length; second += 1) {
        for (let third = second + 1; third < pools.length; third += 1) groups.push([pools[first], pools[second], pools[third]]);
      }
    }
    groups.sort((a, b) => stableHash(`${releaseId}|${date}|${scope}|${metricId}|${a.map((pool) => pool.country).join('|')}`)
      - stableHash(`${releaseId}|${date}|${scope}|${metricId}|${b.map((pool) => pool.country).join('|')}`));
    for (const group of groups) {
      const attempt = [];
      function chooseNation(index) {
        if (index === group.length) return true;
        for (const row of group[index].rows) {
          if (attempt.some((candidate) => candidate.value === row.value)) continue;
          attempt.push(row);
          if (chooseNation(index + 1)) return true;
          attempt.pop();
        }
        return false;
      }
      if (chooseNation(0)) { chosen.push(...attempt); break; }
    }
  } else {
    for (const row of pools[0]?.rows || []) {
      if (chosen.some((candidate) => candidate.value === row.value)) continue;
      chosen.push(row);
      if (chosen.length === 3) break;
    }
  }
  if (chosen.length < 3) return null;
  const options = chosen.map((row) => challengeOption(row, metric));
  const answer = [...chosen].sort((a, b) => metric.compare(a.value, b.value))[0];
  const includedCountries = options.map((option) => option.country);
  const excludedCountries = countries.filter((country) => !includedCountries.includes(country));
  const scopeLabel = scope === 'UK' ? 'the United Kingdom, including Northern Ireland'
    : scope === 'GB' ? 'Great Britain; Northern Ireland is excluded' : scope;
  const promptMetric = metricId === 'smallest-majority' ? 'smallest winning majority'
    : metricId === 'largest-majority' ? 'largest winning majority' : 'highest turnout';
  return {
    schemaVersion: 1,
    methodVersion: CLASSROOM_DISCOVERY_METHOD,
    id: `${releaseId}:${date}:${scope}:${metricId}`,
    date,
    releaseId,
    electionId: '2024',
    resultType: 'declared result',
    boundarySetId: '2024',
    source: DISCOVERY_SOURCE,
    scope,
    countries,
    coverage: { includedCountries, excludedCountries },
    metricId,
    prompt: `Among these three released 2024 results in ${scopeLabel}${scope === 'UK' || scope === 'GB' ? ', one from each represented nation' : ''}, which had the ${promptMetric}?`,
    options,
    answerId: answer.seat.id,
    explanation: metric.explanation(answer.seat),
    missingPolicy: 'Only declared 2024 results on the 2024 constituency boundaries with reported, distinct values are included. Missing values are skipped, never treated as zero.',
  };
}

export function classroomWorksheetMarkdown(exercise, {
  releaseHash = '', answerKey = false, lessonTitle = 'Election evidence seminar', learningObjective = '',
} = {}) {
  if (!exercise) return '';
  const plainText = (value, fallback, maximum) => String(value ?? '').replace(/[\r\n\u0000-\u001f]+/g, ' ').trim().slice(0, maximum) || fallback;
  const title = plainText(lessonTitle, 'Election evidence seminar', 160);
  const objective = plainText(learningObjective, 'Use released constituency data to compare a stated measure, its units and the limits of the evidence.', 500);
  const options = exercise.options.map((option) => `- ${option.name} (${option.country}; ${option.id})`).join('\n');
  const evidence = exercise.options.map((option) => `| ${option.name} | ${option.country} | ${option.valueLabel} | ${Number.isSafeInteger(option.electorate) ? option.electorate.toLocaleString('en-GB') : 'Not reported'} | ${Number.isSafeInteger(option.validVotes) ? option.validVotes.toLocaleString('en-GB') : 'Not reported'} |`).join('\n');
  const key = exercise.options.find((option) => option.id === exercise.answerId);
  const schedule = [
    ['0–5 min', 'Make a prediction', 'Choose one of the three constituencies and record your answer before looking up the values.'],
    ['5–15 min', 'Read the measure', 'Identify the unit and, for turnout, the electorate denominator. Compare all three released rows.'],
    ['15–30 min', 'Inspect places', 'Open two or more named constituencies in GennyTracks; note one similarity and one difference.'],
    ['30–40 min', 'Test an explanation', 'Explain why the measure alone does not establish a cause or a wider political trend.'],
    ['40–50 min', 'Write an evidence note', 'State the observed value, source, geography and one limitation in a short paragraph.'],
  ].map(([time, activity, task]) => `| ${time} | ${activity} | ${task} |`).join('\n');
  const header = `# ${answerKey ? 'Lecturer guide' : 'Student worksheet'}: ${title}\n\n**Duration:** 50 minutes  \n**Learning objective:** ${objective}\n\n## Session sequence\n\n| Time | Activity | Task |\n| --- | --- | --- |\n${schedule}\n\n## Investigation question\n\n${exercise.prompt}\n\n## Constituencies in this exercise\n\n${options}\n\n`;
  const studentTasks = `## Student tasks\n\n1. Make and record a prediction before inspecting the values.\n2. For each constituency, record the reported measure and explain its unit. For turnout, name the electorate denominator.\n3. Compare at least two named places in GennyTracks and describe one difference without claiming it caused the result.\n4. Write an evidence note with the value, source, geography and one limitation. Separate the declared 2024 result from any modelled or hypothetical scenario.\n\n`;
  const lecturer = answerKey ? `## Lecturer preparation and discussion guide\n\n- Open the pinned student link before class and confirm that the same three released constituencies load.\n- Ask students to state the measure and denominator before discussing why the places differ.\n- Keep descriptive evidence separate from causal explanations; the exercise does not identify why a result occurred.\n- Check that students distinguish declared 2024 results from the 2019 notional model and from hypothetical Lab scenarios.\n\n## Lecturer answer and evidence\n\n**Answer:** ${key?.name || 'Not available'} (${key?.id || 'Not reported'}), ${key?.valueLabel || 'Not reported'}.\n\n${exercise.explanation}\n\n| Constituency | Nation | Measure | Electorate denominator | Valid votes context |\n| --- | --- | --- | ---: | ---: |\n${evidence}\n\n` : '';
  return `${header}${studentTasks}${lecturer}## Method and source\n\n${exercise.missingPolicy}\n\nSource: [${exercise.source.label}](${exercise.source.url}), ${exercise.source.licence}. Result type: ${exercise.resultType}; election: 2024; boundaries: ${exercise.boundarySetId}.\n\nData release: ${exercise.releaseId}${releaseHash ? `; content SHA-256: ${releaseHash}` : '; content hash unavailable in this deployment'}. Exercise method: ${exercise.methodVersion}; seminar sequence: ${CLASSROOM_SESSION_METHOD}. Scope: ${exercise.scope === 'UK' ? 'UK, including Northern Ireland' : exercise.scope === 'GB' ? 'Great Britain; Northern Ireland is excluded' : exercise.scope}. This is an evidence exercise, not a forecast.\n`;
}

export function classroomAssignmentUrl(href, {
  date, releaseId, releaseHash = '', scope = 'UK', metricId = 'smallest-majority',
  lessonTitle = 'Election evidence seminar', learningObjective = 'Use released constituency data to compare a stated measure, its units and the limits of the evidence.',
}) {
  const allowedScopes = ['UK', 'GB', ...UK_NATIONS];
  const allowedMetrics = ['smallest-majority', 'largest-majority', 'highest-turnout'];
  const safeTitle = String(lessonTitle || '').trim();
  const safeObjective = String(learningObjective || '').trim();
  if (!allowedScopes.includes(scope) || !allowedMetrics.includes(metricId)
    || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))
    || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
    || typeof releaseId !== 'string' || !releaseId || !/^[a-f0-9]{64}$/.test(releaseHash)
    || !safeTitle || safeTitle.length > 160 || !safeObjective || safeObjective.length > 500) {
    throw new Error('A valid date, scope, method, and complete data release pin are required for an assignment link.');
  }
  const url = new URL(href);
  ['scenario', 'lab', 'swing', 'swingParty', 'projection', 'compare', 'compareSeats', 'compareArea', 'compareChanges', 'compareQuery', 'compareSort', 'compareCompatible', 'seat', 'party', 'region', 'q', 'researchDraft', 'storyDraft', 'classTitle', 'classObjective', 'classSessionMethod'].forEach((key) => url.searchParams.delete(key));
  url.searchParams.set('view', 'discovery');
  url.searchParams.set('election', '2024');
  url.searchParams.set('discoveryDate', date);
  url.searchParams.set('classScope', scope);
  url.searchParams.set('classMetric', metricId);
  url.searchParams.set('classMethod', CLASSROOM_DISCOVERY_METHOD);
  url.searchParams.set('classTitle', safeTitle);
  url.searchParams.set('classObjective', safeObjective);
  url.searchParams.set('classSessionMethod', CLASSROOM_SESSION_METHOD);
  url.searchParams.set('dataRelease', releaseId);
  url.searchParams.set('dataHash', releaseHash);
  return url.toString();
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
