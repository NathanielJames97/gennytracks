import { downloadCsvRows } from './share.js';
import { COLOURS, drawWordmark, figureText, rule, dot } from './figure.mjs';
import { partyInk } from './explorer.js';
import { num, pct, pp } from './analysis.js';
import { compare2019NotionalWith2024, modelFixedVoteDhondt, normalizedRegion } from './election-lab.mjs';
import { ELECTION_LAB_SENSITIVITY_VERSION, runElectionLabSensitivity } from './election-lab-sensitivity.mjs';

const BASE_CSV_HEADERS = [
  'record_type', 'release_id', 'model_version', 'assumption_set_id', 'assumptions', 'region',
  'list_id', 'list_or_candidate', 'party', 'fixed_2024_votes', 'fixed_2024_vote_share',
  'fptp_2024_seats', 'regional_list_dhondt_seats', 'seat_change', 'notional_2019_votes',
  'notional_2019_vote_share', 'notional_2019_seats', 'declared_2024_votes',
  'declared_2024_vote_share', 'declared_2024_seats', 'boundary_set_id',
  'release_artifact_sha256', 'source_urls',
];
const SENSITIVITY_CSV_HEADERS = [
  'sensitivity_model_version', 'scenario_scope', 'scenario_target_party', 'run_a_method_version',
  'run_a_swing_pp', 'run_b_method_version', 'focus_region', 'focus_swing_pp', 'off_focus_swing_pp',
  'baseline_target_party_share', 'run_a_target_party_share', 'run_b_target_party_share',
  'aggregate_difference_pp', 'constituency_id', 'constituency_name', 'baseline_winner',
  'run_a_winner', 'run_b_winner', 'run_a_winner_changed', 'run_b_winner_changed',
  'baseline_margin_pp', 'run_a_margin_pp', 'run_b_margin_pp', 'comparison_reason',
];
const CSV_HEADERS = [...BASE_CSV_HEADERS, ...SENSITIVITY_CSV_HEADERS];

function releaseMetadata({ manifest, state = {} }) {
  return {
    releaseId: manifest.releaseId,
    modelVersion: manifest.modelVersion,
    assumptionSetId: manifest.method.id,
    assumptions: JSON.stringify({
      allocation: manifest.method.allocation,
      regions: manifest.method.regions,
      threshold: manifest.method.threshold,
      independents: manifest.method.independentPolicy,
      northernIreland: manifest.method.northernIrelandPolicy,
      tie: manifest.method.tiePolicy,
      selectedRegion: state.region || 'UK',
    }),
    boundarySetId: manifest.datasets.declared2024.boundarySetId,
    artifactHashes: manifest.files.map((file) => `${file.path}:${file.sha256}`).join('; '),
    sourceUrls: manifest.sources.map((source) => source.url).join('; '),
  };
}

function checkedSensitivity(manifest, declared, pins) {
  if (pins?.releaseId !== manifest.releaseId || pins?.baseModelVersion !== manifest.modelVersion
    || pins?.modelVersion !== ELECTION_LAB_SENSITIVITY_VERSION) {
    throw new Error('The sensitivity share pin does not match the loaded release and model.');
  }
  return runElectionLabSensitivity(declared.results, pins);
}

export function electionLabCsvRows({ manifest, declared, notional, state = {} }) {
  if (!manifest || !declared || !notional) throw new Error('The frozen Election Lab release has not loaded.');
  const model = modelFixedVoteDhondt(declared.results);
  const bridge = compare2019NotionalWith2024(notional, declared);
  const meta = releaseMetadata({ manifest, state });
  const rows = [];
  model.parties.forEach((party) => rows.push([
    'national-fptp-vs-regional-dhondt', meta.releaseId, meta.modelVersion, meta.assumptionSetId,
    meta.assumptions, 'United Kingdom', '', party.party, party.party, party.votes,
    party.voteShare, party.fptpSeats, party.dhondtSeats, party.seatChange,
    '', '', '', '', '', '', meta.boundarySetId, meta.artifactHashes, meta.sourceUrls,
  ]));
  model.regions.forEach((region) => region.allocations.forEach((list) => rows.push([
    'regional-list-allocation', meta.releaseId, meta.modelVersion, meta.assumptionSetId,
    meta.assumptions, region.name, list.id, list.label, list.party, list.votes,
    list.voteShare, '', list.seats, '', '', '', '', '', '', '', meta.boundarySetId,
    meta.artifactHashes, meta.sourceUrls,
  ])));
  bridge.forEach((party) => rows.push([
    'same-boundary-2019-notional-vs-2024-declared', meta.releaseId, meta.modelVersion,
    meta.assumptionSetId, meta.assumptions, 'United Kingdom', '', party.party, party.party,
    '', '', '', '', party.seatChange, party.notional2019Votes, party.notional2019VoteShare,
    party.notional2019Seats, party.declared2024Votes, party.declared2024VoteShare,
    party.declared2024Seats, meta.boundarySetId, meta.artifactHashes, meta.sourceUrls,
  ]));
  const baseRows = rows.map((row) => [...row, ...Array(SENSITIVITY_CSV_HEADERS.length).fill('')]);
  const pins = state.sensitivity;
  const sensitivity = pins ? checkedSensitivity(manifest, declared, pins) : null;
  const sensitivityRows = [];
  if (pins) {
    const scenarioAssumptions = JSON.stringify({
      interpretation: 'scenario, not forecast',
      methodVersion: sensitivity.methodVersion,
      sensitivityModelVersion: sensitivity.modelVersion,
      assumptionSetId: pins.assumptionSetId,
      assumptions: pins.assumptions,
      scope: sensitivity.scope,
      targetParty: sensitivity.party,
      runA: { swingPoints: sensitivity.nationalSwingPoints },
      runB: {
        focusRegion: sensitivity.focusRegion,
        focusMultiplier: sensitivity.focusMultiplier,
        focusSwingPoints: sensitivity.focusSwingPoints,
        offFocusSwingPoints: sensitivity.outsideSwingPoints,
        aggregateMatched: sensitivity.aggregateMatches,
      },
    });
    sensitivity.rows.forEach((row) => sensitivityRows.push([
      'regional-swing-sensitivity', meta.releaseId, meta.modelVersion, meta.assumptionSetId,
      scenarioAssumptions, row.region, row.id, row.name, sensitivity.party, row.validVotes,
      row.baselineTargetShare, '', '', '', '', '', '', '', '', '', meta.boundarySetId,
      meta.artifactHashes, meta.sourceUrls,
      sensitivity.modelVersion, sensitivity.scope, sensitivity.party, sensitivity.methodVersion,
      sensitivity.nationalSwingPoints, sensitivity.methodVersion, sensitivity.focusRegion,
      sensitivity.focusSwingPoints, sensitivity.outsideSwingPoints ?? '', sensitivity.baselineTargetShare,
      sensitivity.runATargetShare, sensitivity.runBTargetShare, sensitivity.aggregateDifference * 100,
      row.id, row.name, row.before.winner, row.a.winner, row.b.winner, row.aFlip, row.bFlip,
      row.before.marginPoints, row.a.marginPoints, row.b.marginPoints, row.reason,
    ]));
  }
  return { headers: CSV_HEADERS, rows: [...baseRows, ...sensitivityRows], model, bridge, metadata: meta, sensitivity };
}

export function downloadElectionLabCsv(data) {
  const { headers, rows, metadata } = electionLabCsvRows(data);
  const releaseSuffix = metadata.releaseId.replace(/^gennytracks-/, '');
  downloadCsvRows(`genny-tracks-${releaseSuffix}-regional-dhondt.csv`, headers, rows);
}

const REPLAY_CSV_HEADERS = [
  'row_type', 'as_of_date', 'geography', 'matched_seats', 'baseline_election_id', 'held_out_election_id',
  'release_id', 'release_model_version', 'replay_model_version', 'poll_archive_updated_at', 'method_version',
  'poll_id', 'pollster', 'fieldwork_start', 'fieldwork_end', 'source_published_date', 'source_url', 'source_level',
  'source_note', 'poll_archive_name', 'poll_archive_source_url', 'poll_archive_attribution', 'poll_archive_license',
  'input_party_shares', 'metric_local_party_share_mae', 'metric_party_seat_mae', 'metric_total_party_seat_error',
  'party', 'projected_party_seats', 'held_out_party_seats', 'party_seat_error', 'assumptions',
];

export function historicalReplayCsvRows({
  manifest,
  asOf,
  geography = 'GB',
  replayVersion,
  pollArchiveUpdatedAt,
  baselineRun,
  pollRun,
  poll,
  pollArchiveProvider = {},
}) {
  if (!manifest || !baselineRun?.metrics || !pollRun?.metrics || !poll) {
    throw new Error('A source-verified historical replay and both score rows are required for export.');
  }
  const common = {
    asOf,
    geography,
    baselineElection: baselineRun.baselineElection?.id || '',
    targetElection: pollRun.targetElection?.id || '',
    release: manifest.releaseId,
    releaseModel: manifest.modelVersion,
    replayModel: replayVersion,
    archiveDate: pollArchiveUpdatedAt || '',
    pollId: poll.id,
    pollster: poll.pollster,
    fieldworkStart: poll.fieldworkStart || '',
    fieldworkEnd: poll.fieldworkEnd || '',
    publishedDate: poll.publishedDate || '',
    sourceUrl: poll.sourceUrl || '',
    sourceLevel: poll.sourceLevel || '',
    sourceNote: poll.sourceNote || '',
    archiveName: pollArchiveProvider.name || '',
    archiveSourceUrl: pollArchiveProvider.sourceUrl || '',
    archiveAttribution: pollArchiveProvider.attribution || '',
    archiveLicense: pollArchiveProvider.license || '',
    inputShares: JSON.stringify(poll.shares || {}),
  };
  const definitions = [
    {
      label: 'carry-forward 2019 notional baseline',
      run: baselineRun,
      assumptions: 'Keep local 2019 published-notional party shares unchanged on 2024 boundaries.',
    },
    {
      label: 'poll-to-seat replay',
      run: pollRun,
      assumptions: (pollRun.scenario?.assumptions || []).join(' | '),
    },
  ];
  const rows = definitions.flatMap(({ label, run, assumptions }) => {
    const metric = run.metrics;
    const summary = [
      'model-score', asOf, geography, metric.matchedSeats, common.baselineElection, common.targetElection,
      common.release, common.releaseModel, common.replayModel, common.archiveDate,
      label === 'poll-to-seat replay' ? run.method : baselineRun.method,
      common.pollId, common.pollster, common.fieldworkStart, common.fieldworkEnd, common.publishedDate,
      common.sourceUrl, common.sourceLevel, common.sourceNote, common.archiveName, common.archiveSourceUrl,
      common.archiveAttribution, common.archiveLicense, common.inputShares, metric.meanAbsoluteLocalPartyShareError,
      metric.meanAbsolutePartySeatError, metric.totalAbsolutePartySeatError, '', '', '', '', assumptions,
    ];
    const partyRows = metric.seatCounts.map((entry) => [
      'party-seat-error', asOf, geography, metric.matchedSeats, common.baselineElection, common.targetElection,
      common.release, common.releaseModel, common.replayModel, common.archiveDate,
      run.method, common.pollId, common.pollster, common.fieldworkStart, common.fieldworkEnd,
      common.publishedDate, common.sourceUrl, common.sourceLevel, common.sourceNote, common.archiveName,
      common.archiveSourceUrl, common.archiveAttribution, common.archiveLicense, common.inputShares, '', '', '', entry.party,
      entry.projected, entry.actual, entry.error, assumptions,
    ]);
    return [summary, ...partyRows];
  });
  return { headers: REPLAY_CSV_HEADERS, rows };
}

export function downloadHistoricalReplayCsv(data) {
  const { headers, rows } = historicalReplayCsvRows(data);
  downloadCsvRows('genny-tracks-historical-poll-replay.csv', headers, rows);
}

function tableRows(data) {
  const { manifest, declared, notional, state = {} } = data;
  const model = modelFixedVoteDhondt(declared.results);
  const bridge = compare2019NotionalWith2024(notional, declared);
  const selectedRegion = state.region && state.region !== 'UK'
    ? model.regions.find((region) => region.name === state.region) : null;
  return {
    model,
    bridge,
    selectedRegion,
    release: manifest.releaseId,
    modelVersion: manifest.modelVersion,
    assumptions: manifest.method,
    sources: manifest.sources,
  };
}

export function buildElectionLabPngLayout(data) {
  const report = tableRows(data);
  const regionRows = report.selectedRegion
    ? report.selectedRegion.allocations.map((row) => [row.label, row.votes, row.voteShare, row.seats])
    : report.model.regions.map((row) => [row.name, row.validVotes, null, row.allocatedSeats]);
  return {
    width: 1600,
    height: 900,
    slide: labSlide(data, report),
    title: 'UK Election Lab',
    subtitle: 'Declared 2024 FPTP and fixed-vote regional list D’Hondt · illustrative counterfactual',
    release: report.release,
    modelVersion: report.modelVersion,
    regionHeading: report.selectedRegion ? `${report.selectedRegion.name} regional list allocation` : 'Regional seat totals',
    nationalRows: report.model.parties.map((row) => [row.party, row.voteShare, row.fptpSeats, row.dhondtSeats, row.seatChange]),
    regionRows,
    regionColumns: report.selectedRegion ? ['List or candidate', 'Fixed votes', 'Vote share', 'D’Hondt seats'] : ['Region', 'Valid votes', 'Vote share', 'Seats allocated'],
    bridgeRows: report.bridge.map((row) => [row.party, row.notional2019VoteShare, row.notional2019Seats, row.declared2024VoteShare, row.declared2024Seats, row.seatChange]),
    methodLines: [
      'Rule: for each regional seat, award it to the highest votes ÷ (seats already allocated + 1).',
      'Regions: the nine English regions, Wales, Scotland, and Northern Ireland.',
      'Threshold: none. Every recorded party-list vote is eligible.',
      'Independents: separate one-candidate lists; headline seat totals aggregate them.',
      'Ties: exact quotient tie, then en-GB alphabetical list label, then stable list ID.',
    ],
    sourceLines: report.sources.map((source) => `${source.name} · ${source.url} · ${source.license}`),
    attributions: report.sources.map((source) => source.attribution),
    assumptions: report.assumptions,
  };
}

function labSlide({ manifest, declared, state = {} }, report) {
  if (state.section === 'bridge') {
    return {
      key: '2019-to-2024', model: '2019 notional on 2024 boundaries',
      title: 'UK seats · 2019 notional to 2024',
      detail: 'The 2019 figures estimate results on 2024 boundaries. The 2024 results are declared.',
      columns: ['2024 votes', '2019 notional', '2024 declared'],
      rows: report.bridge.map((r) => [r.party, r.declared2024VoteShare, r.notional2019Seats, r.declared2024Seats]),
      note: 'Seat changes compare winning parties on the same boundaries. They do not measure how individuals voted.',
      source: 'UK Parliament Election Results and House of Commons Library, CBP-10009 · Open Parliament Licence v3.0',
    };
  }
  if (state.section === 'swing') {
    const result = checkedSensitivity(manifest, declared, state.sensitivity);
    const parties = new Map();
    const increment = (party, i) => {
      if (!parties.has(party)) parties.set(party, [party, 0, 0, 0]);
      parties.get(party)[i]++;
    };
    let differences = 0;
    for (const { before, a, b } of result.rows) {
      increment(before.winner, 1);
      increment(a.winner, 2);
      increment(b.winner, 3);
      if (a.winner !== b.winner) differences++;
    }
    const { focusRegion, outsideSwingPoints: outside, party, focusSwingPoints: focus, nationalSwingPoints: uniform } = result;
    const points = (n) => pp(n / 100, 2) + ' pp';
    const shifts = outside === null ? 'One region in scope' :
      focusRegion + ' ' + points(focus) + ' · Elsewhere ' + points(outside);
    return {
      key: 'regional-swing',
      title: 'Regional swing · ' + (result.scope === 'NI' ? 'Northern Ireland' : 'Great Britain'),
      detail: party + '   ·   Uniform ' + points(uniform) + '   ·   ' + shifts,
      columns: ['2024 seats', 'Uniform', 'Regional'],
      rows: [...parties.values()],
      note: 'Hypothetical swings. ' + differences + ' of ' + result.seatCount + ' winners differ. ' + party
        + ' share by valid votes is ' + pct(result.runATargetShare, 3) + ' vs ' + pct(result.runBTargetShare, 3) + '.',
      model: result.modelVersion,
    };
  }

  const area = report.selectedRegion;
  const model = area ? modelFixedVoteDhondt(declared.results.filter((r) => normalizedRegion(r) === area.name)) : report.model;
  return {
    key: area ? area.name.toLowerCase().replaceAll(' ', '-') : 'national',
    title: (area?.name || 'United Kingdom') + ' · FPTP and D’Hondt',
    detail: '2024 general election   ·   ' + num(model.totalValidVotes) + ' valid votes held fixed   ·   '
      + model.totalSeats + ' seats   ·   Hypothetical regional lists',
    columns: ['2024 votes', 'Actual FPTP', 'D’Hondt'],
    rows: model.parties.map((r) => [r.party, r.voteShare, r.fptpSeats, r.dhondtSeats]),
    note: 'Each region keeps its seat count. Highest votes ÷ (seats + 1) wins each round. No threshold. Independents compete separately.',
  };
}

// Preserve both seat totals and the full vote denominator, even for parties
// without a winner. The CSV retains the ungrouped lists and candidate rows.
function slideRows(slide) {
  const rows = [...slide.rows].sort((a, b) => b[3] - a[3] || b[2] - a[2] || b[1] - a[1]);
  const winners = rows.filter((row) => row[2] || row[3] || (slide.key === 'regional-swing' && row[1]));
  if (rows.length === winners.length && winners.length <= 9) return winners;
  const kept = winners.slice(0, 8);
  const other = rows.filter((row) => !kept.includes(row));
  return [...kept, ['All remaining parties', ...[1, 2, 3].map((i) => other.reduce((sum, r) => sum + r[i], 0))]];
}

export function renderElectionLabPng(data) {
  if (typeof document === 'undefined') throw new Error('PNG export requires a browser document.');
  const layout = buildElectionLabPngLayout(data);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not create a canvas for the Election Lab PNG.');
  const { slide } = layout;
  const rows = slideRows(slide);
  const { background, muted, text, line, accent } = COLOURS;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, layout.width, layout.height);
  drawWordmark(ctx, 1548, 66);
  figureText(ctx, slide.title, 52, 73, 44, 755, text, 'left', 1230);
  figureText(ctx, slide.detail, 52, 118, 24, 460, muted, 'left', 1480);
  rule(ctx, 52, 147, 1496);
  const columns = ['Party', ...slide.columns, 'Change in seats'];
  const x = [52, 536, 768, 988, 1548];
  columns.forEach((label, i) => figureText(ctx, label, x[i], 195, 23, 640, muted, i ? 'right' : 'left'));
  const max = Math.max(1, ...rows.map(([, , before, after]) => Math.abs(after - before)));
  const height = Math.min(91, 528 / rows.length);
  rows.forEach(([party, value, before, after], i) => {
    const y = 217 + height * (i + .5) + 9;
    const change = after - before;
    rule(ctx, 52, 217 + height * i, 1496);
    if (party !== 'All remaining parties') dot(ctx, 63, y - 9, partyInk(party), 10);
    figureText(ctx, party, 91, y, 26, 560, text, 'left', 322);
    figureText(ctx, slide.key === 'regional-swing' ? value : pct(value), x[1], y, 26, 480, muted, 'right');
    figureText(ctx, before, x[2], y, 27, 530, text, 'right');
    figureText(ctx, after, x[3], y, 27, 740, text, 'right');
    const colour = change > 0 ? accent : '#64788e';
    ctx.fillStyle = line;
    ctx.fillRect(1248, y - 29, 2, 40);
    ctx.fillStyle = colour;
    ctx.fillRect(1249, y - 20, 198 * change / max, 22);
    figureText(ctx, (change > 0 ? '+' : '') + change, x[4], y, 25, 670, change > 0 ? accent : text, 'right');
  });
  rule(ctx, 52, 217 + rows.length * height, 1496);
  figureText(ctx, slide.note, 52, 789, 21, 490, text, 'left', 1496);
  figureText(ctx, slide.source || 'House of Commons Library, CBP-10009 · Open Parliament Licence v3.0', 52, 830, 18, 450, muted);
  figureText(ctx, 'Election Lab  ·  ' + layout.release + '  ·  ' + (slide.model || layout.modelVersion), 52, 862, 18, 590, accent);
  return { canvas, layout };
}

export async function downloadElectionLabPng(data) {
  await document.fonts?.ready;
  const { canvas, layout } = renderElectionLabPng(data);
  const blob = await new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new Error('This browser does not support PNG canvas export.'));
      return;
    }
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error('The Election Lab PNG could not be created.')), 'image/png');
  });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = `genny-tracks-${data.manifest.releaseId.replace(/^gennytracks-/, '')}-${layout.slide.key}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
