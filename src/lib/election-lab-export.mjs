import { downloadCsvRows } from './share.js';
import { compare2019NotionalWith2024, modelFixedVoteDhondt } from './election-lab.mjs';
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
  let sensitivity = null;
  const sensitivityRows = [];
  if (pins) {
    if (pins.releaseId !== manifest.releaseId || pins.baseModelVersion !== manifest.modelVersion
      || pins.modelVersion !== ELECTION_LAB_SENSITIVITY_VERSION) {
      throw new Error('The sensitivity share pin does not match the loaded release and model.');
    }
    sensitivity = runElectionLabSensitivity(declared.results, pins);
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
    width: 1440,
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

function writeText(ctx, value, x, y, maxWidth, font = '12px Arial', colour = '#202735') {
  ctx.font = font;
  ctx.fillStyle = colour;
  const text = String(value ?? '');
  if (ctx.measureText(text).width <= maxWidth) { ctx.fillText(text, x, y); return; }
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) clipped = clipped.slice(0, -1);
  ctx.fillText(`${clipped}…`, x, y);
}

function drawTable(ctx, rows, columns, x, y, widths, rowHeight = 25) {
  ctx.fillStyle = '#eef1f5';
  ctx.fillRect(x, y, widths.reduce((sum, width) => sum + width, 0), rowHeight);
  let columnX = x;
  columns.forEach((label, index) => {
    writeText(ctx, label, columnX + 8, y + 17, widths[index] - 16, 'bold 11px Arial', '#4d596b');
    columnX += widths[index];
  });
  rows.forEach((row, rowIndex) => {
    const rowY = y + rowHeight + rowIndex * rowHeight;
    ctx.fillStyle = rowIndex % 2 ? '#f8f9fb' : '#ffffff';
    ctx.fillRect(x, rowY, widths.reduce((sum, width) => sum + width, 0), rowHeight);
    let cellX = x;
    row.forEach((value, index) => {
      const isShare = typeof value === 'number' && columns[index].toLowerCase().includes('share');
      const formatted = value === null || value === undefined || value === '' ? '—'
        : isShare ? `${(value * 100).toFixed(1)}%`
          : typeof value === 'number' ? value.toLocaleString('en-GB') : value;
      writeText(ctx, formatted, cellX + 8, rowY + 17, widths[index] - 16, '12px Arial');
      cellX += widths[index];
    });
    ctx.strokeStyle = '#e2e6ec';
    ctx.beginPath(); ctx.moveTo(x, rowY + rowHeight); ctx.lineTo(x + widths.reduce((sum, width) => sum + width, 0), rowY + rowHeight); ctx.stroke();
  });
  return y + rowHeight + rows.length * rowHeight;
}

export function renderElectionLabPng(data) {
  if (typeof document === 'undefined') throw new Error('PNG export requires a browser document.');
  const layout = buildElectionLabPngLayout(data);
  const top = 34;
  const nationalTop = 145;
  const regionTop = nationalTop + 35 + (layout.nationalRows.length + 1) * 25 + 44;
  const bridgeTop = regionTop + 46 + (layout.regionRows.length + 1) * 25 + 48;
  const footerTop = bridgeTop + 44 + (layout.bridgeRows.length + 1) * 25 + 30;
  const footerRows = layout.methodLines.length + layout.sourceLines.length + layout.attributions.length;
  const height = footerTop + footerRows * 22 + 70;
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not create a canvas for the Election Lab PNG.');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, layout.width, height);
  writeText(ctx, layout.title, top, 38, layout.width - top * 2, 'bold 30px Arial', '#202735');
  writeText(ctx, layout.subtitle, top, 66, layout.width - top * 2, '16px Arial', '#596579');
  writeText(ctx, `Release ${layout.release} · model ${layout.modelVersion}`, top, 92, layout.width - top * 2, '13px Arial', '#596579');
  writeText(ctx, 'National 2024 party totals', top, nationalTop, layout.width - top * 2, 'bold 18px Arial');
  drawTable(ctx, layout.nationalRows, ['Party', '2024 vote share', 'FPTP seats', 'List seats', 'Seat change'], top, nationalTop + 12, [490, 210, 180, 180, 190]);
  writeText(ctx, layout.regionHeading, top, regionTop, layout.width - top * 2, 'bold 18px Arial');
  drawTable(ctx, layout.regionRows, layout.regionColumns, top, regionTop + 12,
    layout.selectedRegion ? [650, 220, 220, 160] : [490, 330, 220, 210]);
  writeText(ctx, 'Same-boundary 2019 notional and 2024 declared comparison', top, bridgeTop, layout.width - top * 2, 'bold 18px Arial');
  drawTable(ctx, layout.bridgeRows, ['Party', '2019 notional vote share', '2019 notional seats', '2024 vote share', '2024 declared seats', 'Seat change'], top, bridgeTop + 12, [350, 230, 200, 210, 220, 150]);
  writeText(ctx, 'Method and assumptions · fixed 2024 votes · illustrative counterfactual', top, footerTop + 3, layout.width - top * 2, 'bold 13px Arial', '#596579');
  layout.methodLines.forEach((line, index) => writeText(ctx, line, top, footerTop + 25 + index * 22, layout.width - top * 2, '11px Arial', '#596579'));
  const sourcesTop = footerTop + 25 + layout.methodLines.length * 22;
  layout.sourceLines.forEach((line, index) => writeText(ctx, line, top, sourcesTop + index * 22, layout.width - top * 2, '11px Arial', '#596579'));
  const attributionsTop = sourcesTop + layout.sourceLines.length * 22;
  layout.attributions.forEach((line, index) => writeText(ctx, line, top, attributionsTop + index * 22, layout.width - top * 2, '11px Arial', '#596579'));
  writeText(ctx, 'Genny Tracks Election Lab · CSV/PNG summary export', top, height - 20, layout.width - top * 2, '11px Arial', '#778296');
  return { canvas, layout };
}

export async function downloadElectionLabPng(data) {
  const { canvas } = renderElectionLabPng(data);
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
  link.download = `genny-tracks-${data.manifest.releaseId.replace(/^gennytracks-/, '')}-summary.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
