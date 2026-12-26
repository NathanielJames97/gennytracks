import { decodeReplay, encodeReplay } from './replay-codec';
import { FILTER_KEYS, partyShare, readExplorerFilters } from './explorer';
import { SCENARIO_ELIGIBILITY_POLICY, SCENARIO_METHOD_VERSION } from './scenario';

const CLASS_KEYS = ['classTitle', 'classMethod', 'classScope', 'classMetric', 'classObjective', 'classSessionMethod'];
const SHARE_KEYS = [
  ...CLASS_KEYS, 'lesson',
  ...FILTER_KEYS,
  'election', 'mode', 'party', 'region', 'seat', 'view', 'compare', 'q', 'swingParty',
  'swing', 'projection', 'scenario', 'scenarioView', 'scenarioMethod', 'scenarioEligibility',
  'compareArea', 'compareChanges', 'compareQuery', 'compareSort', 'compareCompatible', 'compareSeats', 'compareView', 'compareMeasure', 'lab',
  'dataRelease', 'dataHash', 'discoveryDate', 'resultMeasure', 'pollArea', 'pollDays', 'pollster', 'pollParty', 'pollDate', 'testYear', 'testInput', 'testMethod',
];

export function readShareState() {
  if (typeof window === 'undefined') return {};
  const params = new URLSearchParams(window.location.search);
  const state = Object.fromEntries(SHARE_KEYS.filter((key) => !['scenario', 'lab'].includes(key))
    .map((key) => [key, params.get(key)]).filter(([, value]) => value !== null));
  if (params.has('scenario')) {
    const raw = params.get('scenario');
    const scenario = decodeReplay(raw);
    if (scenario) state.scenario = scenario;
    else if (!raw.startsWith('{') || (!state.swingParty && !state.swing)) state.scenario = { shareEncoding: 'unreadable' };
  }
  if (params.has('lab')) {
    state.lab = decodeReplay(params.get('lab')) || { invalid: true };
  }
  const rawCompareSeats = params.get('compareSeats');
  if (rawCompareSeats !== null) {
    state.compareSeats = [...new Set(rawCompareSeats.split(',').map((id) => id.trim()).filter(Boolean))].slice(0, 5);
  }
  return state;
}

// Public links and exports must not inherit account invitations, private
// fragments or tracking parameters from the page that opened the app.
export function publicResearchUrl(href = window.location.href) {
  const url = new URL(href);
  const safe = new URL(url.pathname, url.origin);
  for (const key of SHARE_KEYS) {
    if (url.searchParams.has(key)) safe.searchParams.set(key, url.searchParams.get(key));
  }
  return safe.href;
}

export function writeShareState(state, push = false) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  SHARE_KEYS.forEach((key) => url.searchParams.delete(key));
  const scenarioSwing = state.swing ?? state.scenario?.swing;
  const values = {
    ...readExplorerFilters(state.filters),
    compareView: state.view === 'compare' && (state.compareView !== 'overview' || state.compareSeats?.length) ? state.compareView : null,
    compareMeasure: state.view === 'compare' && state.compareMeasure === 'votes' ? 'votes' : null,
    compareArea: state.comparisonFilters?.area,
    compareChanges: state.comparisonFilters?.changesOnly === false ? '0' : null,
    compareQuery: state.comparisonFilters?.query,
    compareSort: state.comparisonFilters?.sort === 'name' ? null : state.comparisonFilters?.sort,
    compareCompatible: state.compareCompatible ? '1' : null,
    compareSeats: ['compare', 'list'].includes(state.view) && state.compareSeats?.length
      ? [...new Set(state.compareSeats)].slice(0, 5).join(',') : null,
    election: state.election,
    pollArea: state.view === 'polling' ? state.pollArea : null,
    pollDays: state.view === 'polling' ? state.pollDays : null,
    pollster: state.view === 'polling' ? state.pollster : null,
    pollParty: state.view === 'polling' ? state.pollParty : null,
    pollDate: ['polling', 'backtest'].includes(state.view) ? state.pollDate : null,
    scenarioView: state.view === 'scenario' ? state.scenarioView : null,
    testYear: state.view === 'backtest' ? state.testYear : null,
    testInput: state.view === 'backtest' ? state.testInput : null,
    testMethod: state.view === 'backtest' ? state.testMethod : null,
    resultMeasure: state.view === 'correlate' ? state.resultMeasure : null,
    mode: state.mode === 'winner' ? null : state.mode,
    party: state.party,
    region: state.region,
    seat: state.seat,
    view: state.view === 'overview' ? null : state.view,
    compare: state.compare,
    q: state.query,
    swingParty: state.swingParty ?? state.scenario?.party,
    swing: scenarioSwing && Number(scenarioSwing) !== 0 ? scenarioSwing : null,
    projection: state.projection ? '1' : null,
    scenario: state.scenario ? encodeReplay(state.scenario) : null,
    lab: state.lab ? encodeReplay(state.lab) : null,
    dataRelease: state.dataReleaseId,
    dataHash: state.dataReleaseHash,
    lesson: state.view === 'discovery' && ['studio', 'trail'].includes(state.lesson) ? state.lesson : null,
    ...(state.view === 'discovery' && state.lesson === 'assignment'
      ? Object.fromEntries(CLASS_KEYS.map((key) => [key, state.assignment?.[key]])) : {}),
    discoveryDate: state.view === 'discovery' ? state.discoveryDate : null,
    scenarioMethod: state.scenarioMethod ?? state.scenario?.methodVersion,
    scenarioEligibility: state.scenarioEligibility ?? state.scenario?.eligibilityPolicy,
  };
  Object.entries(values).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== '') url.searchParams.set(key, value);
  });
  const method = push ? 'pushState' : 'replaceState';
  if (window.location.href !== url.href) window.history[method]({}, '', url.pathname + url.search + url.hash);
}

function csvCell(value) {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^\s*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function csvRowsToText(headers, rows = []) {
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export function downloadCsvText(filename, csvText) {
  const blob = new Blob(['\uFEFF' + csvText], { type: 'text/csv;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}

export function downloadCsvRows(filename, headers, rows = []) {
  downloadCsvText(filename, csvRowsToText(headers, rows));
}

// Record the assumptions that generated these seats, without exporting
// unrelated saved runs, game state or private working titles.
function exportScenarioInputs(scenario, dataReleaseId, dataReleaseHash) {
  const { method, geography, requestedShares, source, assumptions, party, swing,
    methodVersion, eligibilityPolicy, regionalShares, seatOverrides } = scenario;
  return {
    dataReleaseId, dataReleaseHash, baselineElection: { id: '2024', label: '2024 general election' },
    method, geography, requestedShares: requestedShares || null, regionalShares: regionalShares || {},
    seatOverrides: seatOverrides || {}, party, swing, methodVersion, eligibilityPolicy, source, assumptions,
  };
}

function stableJson(value) {
  return JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
}

export function seatsToCsv(seats, election, simulated = false, scenario = null, options = {}) {
  const { releaseId, hash, support, metrics = [], search, mode, outcome } = options;
  const matches = search?.kind === 'candidates';
  const metricKey = mode?.startsWith('census:') ? mode.slice(7) : null;
  const scenarioInputs = simulated && scenario && releaseId && election?.id === '2024'
    ? exportScenarioInputs(scenario, releaseId, hash) : scenario || {};
  const source = scenarioInputs.source || {};
  const targetParty = scenarioInputs.party ?? scenarioInputs.swingParty
    ?? (seats || []).find((seat) => seat.simulated)?.simulatedTargetParty ?? '';
  const shiftPoints = scenarioInputs.swing ?? scenarioInputs.shiftPoints
    ?? scenarioInputs.changePoints ?? scenarioInputs.deltaPoints ?? '';
  const methodVersion = scenarioInputs.method ?? scenarioInputs.methodVersion
    ?? (seats || []).find((seat) => seat.scenarioMethodVersion)?.scenarioMethodVersion
    ?? (simulated ? SCENARIO_METHOD_VERSION : '');
  const eligibilityPolicy = scenarioInputs.eligibilityPolicy ?? scenarioInputs.eligibility
    ?? (seats || []).find((seat) => seat.scenarioEligibilityPolicy)?.scenarioEligibilityPolicy
    ?? (simulated ? SCENARIO_ELIGIBILITY_POLICY : '');
  const excluded = (seats || []).filter((seat) => seat.scenarioExclusion)
    .map((seat) => String(seat.name || seat.id || '') + ': ' + seat.scenarioExclusion).join('; ');
  const requestedShares = scenarioInputs.requestedShares ?? scenarioInputs.inputs ?? '';
  const encodedShares = requestedShares && typeof requestedShares === 'object' ? stableJson(requestedShares) : requestedShares;
  const encodedInputs = simulated ? stableJson(scenarioInputs) : '';
  const baseline = scenarioInputs.baseline ?? scenarioInputs.baselineElection
    ?? { id: election?.id, label: election?.label || election?.year };
  const geography = scenarioInputs.geography ?? election?.geography ?? 'UK constituencies';
  const boundarySet = election?.boundaryLabel ?? election?.boundarySetId ?? '';
  const header = [
    'election', 'result_type', 'constituency', 'ons_code', 'country', 'region',
    'winner', 'party', 'winner_votes', 'winner_share', 'majority', 'turnout', 'electorate',
    'valid_votes', 'majority_share', 'outcome', 'gained_from', 'boundary_set_id',
    ...(matches ? ['matching_candidates', 'matching_votes_declared'] : []),
    ...(support ? ['selected_party', 'selected_party_share'] : []),
    ...(outcome ? ['election_measure', 'election_measure_fraction'] : []),
    ...(metrics.length ? ['census_year', 'census_source', 'census_method', 'selected_census_measure',
      ...metrics.map((m) => 'census_' + m.seatKey + (m.unit === 'people' ? '_people' : '_fraction'))] : []),
    'source', 'licence', 'release_id', 'release_sha256',
    'baseline_election_id', 'baseline_election', 'geography', 'boundary_set',
    ...(simulated ? ['scenario_status', 'declared_party', 'winner_changed', 'method_version', 'input_party', 'input_change_pp', 'requested_shares',
    'eligibility_policy', 'scenario_target_eligible', 'scenario_exclusion',
    'scenario_exclusions', 'scenario_assumptions', 'scenario_source_kind',
    'scenario_source_id', 'scenario_source_label', 'scenario_source_url', 'scenario_json'] : []),
    'source_links',
  ];
  const rows = (seats || []).map((seat) => [
    election?.label || election?.year,
    simulated && !seat.scenarioHeldAtBaseline ? 'scenario illustration' : election?.isNotional ? 'notional' : 'declared result',
    seat.name, seat.gss || seat.areaCode || seat.id, seat.country, seat.region,
    seat.member,
    seat.partyGroup,
    simulated ? seat.winnerVotes ?? Math.round((seat.winnerShare || 0) * seat.validVotes) : seat.winnerVotes,
    seat.winnerShare, seat.majority,
    seat.turnout, seat.electorate, seat.validVotes, seat.majorityShare,
    seat.resultType, seat.gainedFrom, seat.boundarySetId || election?.boundarySetId,
    ...(matches ? [(search.candidates.get(seat.id) || []).map((row) => row.name).join(' | '),
      (search.candidates.get(seat.id) || []).map((row) => row.votes).join(' | ')] : []),
    ...(support ? [support, partyShare(seat, support)] : []),
    ...(outcome ? [outcome.label, outcome.party ? partyShare(seat, outcome.party) : seat[outcome.key]] : []),
    ...(metrics.length ? [seat.census?.censusYear, seat.census?.censusSource, seat.census?.censusMethod,
      metricKey, ...metrics.map((m) => seat.census?.[m.seatKey])] : []),
    election?.sourceName, election?.sourceLicense, releaseId, hash,
    typeof baseline === 'object' ? baseline.id ?? baseline.electionId ?? '' : baseline,
    typeof baseline === 'object' ? baseline.label ?? baseline.name ?? '' : '',
    geography, boundarySet,
    ...(simulated ? [seat.scenarioHeldAtBaseline ? 'declared result retained' : 'modelled',
    seat.scenarioBaselineParty, seat.scenarioWinnerChanged, methodVersion, targetParty, shiftPoints,
    encodedShares,
    eligibilityPolicy,
    simulated && seat.scenarioTargetEligible !== undefined ? seat.scenarioTargetEligible : '',
    seat.scenarioExclusion || (seat.scenarioHeldAtBaseline ? 'Outside ' + geography + ' scope. Declared result retained.' : ''),
    simulated ? excluded : '',
    scenarioInputs.assumptions && typeof scenarioInputs.assumptions === 'object'
      ? JSON.stringify(scenarioInputs.assumptions) : scenarioInputs.assumptions,
    source.kind, source.id, source.label, source.url,
    encodedInputs] : []),
    [election?.sourceUrl, source.url, seat.sourceUrl].filter(Boolean).join('; '),
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export function downloadCsv(seats, election, simulated = false, scenario = null, options) {
  downloadCsvText(
    'genny-tracks-' + (election?.id || 'election') + (simulated ? '-scenario' : '') + '.csv',
    seatsToCsv(seats, election, simulated, scenario, options),
  );
}

export function downloadBallot(seat, rows, election, releaseId, hash, projected) {
  const header = ['election', 'result_type', 'constituency', 'seat_id', 'boundary_set_id', 'candidate',
    'party', 'party_official', 'sitting_mp', 'votes', 'share', 'share_change', 'valid_votes', 'turnout',
    ...(projected ? ['scenario_share', 'scenario_method'] : []),
    'source', 'source_url', 'licence', 'release_id', 'release_sha256'];
  const fields = rows.map((row, index) => [
    election.id, election.isNotional ? 'notional' : election.candidateDataGranularity === 'party-aggregate'
      ? 'declared party groups' : 'declared result',
    seat.name, seat.gss || seat.id, seat.boundarySetId, row.name, row.party, row.partyOfficial,
    row.name ? row.sittingMp : null, row.votes, row.share, row.change, seat.validVotes, seat.turnout,
    ...(projected ? [projected.simulatedCandidates?.find((r) => r.sourceIndex === index)?.share,
      projected.scenarioMethodVersion] : []),
    election.sourceName, election.sourceUrl, election.sourceLicense, releaseId, hash,
  ]);
  downloadCsvRows('gennytracks-' + election.id + '-' + seat.id + '-ballot.csv', header, fields);
}
