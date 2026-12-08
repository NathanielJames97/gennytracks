const asRows = (value) => Array.isArray(value) ? value
  : Array.isArray(value?.results) ? value.results : [];

export const CONSTITUENCY_DOSSIER_METHOD_VERSION = 'same-boundary-constituency-dossier-v1';

export const CONSTITUENCY_DOSSIER_CSV_HEADERS = [
  'record_type', 'constituency', 'constituency_code', 'boundary_set_id', 'data_release_id',
  'data_release_sha256', 'method_version', 'result_series', 'result_type', 'winner_party',
  'prior_winner_party', 'winner_party_changed', 'prior_majority_votes', 'majority_difference_votes',
  'candidate_name', 'party', 'votes', 'share', 'majority_votes', 'turnout', 'electorate',
  'valid_votes', 'notional_party_votes', 'vote_difference', 'declared_source_name',
  'declared_source_url', 'declared_source_licence', 'notional_source_name', 'notional_source_url',
  'notional_source_licence', 'caveat',
];

function votesByParty(row) {
  const totals = Array.isArray(row?.partyTotals) ? row.partyTotals : [];
  return new Map(totals.filter((item) => typeof item?.party === 'string' && item.party.trim())
    .map((item) => [item.party, Number.isFinite(item.votes) ? item.votes : null]));
}

/** Pair the declared 2024 result with the published 2019 notional result on the same boundaries. */
export function makeConstituencyDossier({
  seatId, seatBoundarySetId, declaredDescriptor, declaredRows, notionalDescriptor, notionalRows,
}) {
  if (!seatId) return { status: 'missing-seat' };
  const isDeclared = declaredDescriptor?.resultType === 'declared result'
    || (declaredDescriptor?.resultType == null && declaredDescriptor?.isNotional === false);
  const isNotional = /notional/i.test(notionalDescriptor?.resultType || '')
    || (notionalDescriptor?.resultType == null && notionalDescriptor?.isNotional === true);
  if (!isDeclared || !isNotional) return { status: 'invalid-release' };

  const boundarySetId = declaredDescriptor.boundarySetId || null;
  if (!boundarySetId || boundarySetId !== notionalDescriptor.boundarySetId
    || seatBoundarySetId !== boundarySetId) {
    return { status: 'boundary-mismatch', declaredBoundarySetId: boundarySetId,
      notionalBoundarySetId: notionalDescriptor.boundarySetId || null };
  }

  const declaredMatches = asRows(declaredRows).filter((row) => row?.id === seatId);
  const notionalMatches = asRows(notionalRows).filter((row) => row?.id === seatId);
  if (declaredMatches.length !== 1 || notionalMatches.length !== 1) {
    return { status: 'missing-result', declaredFound: declaredMatches.length === 1,
      notionalFound: notionalMatches.length === 1 };
  }
  const declared = declaredMatches[0];
  const notional = notionalMatches[0];
  if ([declared, notional].some((row) => row.boundarySetId && row.boundarySetId !== boundarySetId)) {
    return { status: 'boundary-mismatch', declaredBoundarySetId: declared.boundarySetId || boundarySetId,
      notionalBoundarySetId: notional.boundarySetId || boundarySetId };
  }

  const declaredVotes = votesByParty(declared);
  const notionalVotes = votesByParty(notional);
  const declaredWinner = declared.partyGroup || declared.party || null;
  const notionalWinner = notional.partyGroup || notional.party || null;
  const winnerPartyChanged = declaredWinner && notionalWinner ? declaredWinner !== notionalWinner : null;
  const majorityDifference = Number.isFinite(declared.majority) && Number.isFinite(notional.majority)
    ? declared.majority - notional.majority : null;
  const parties = [...new Set([...declaredVotes.keys(), ...notionalVotes.keys()])];
  const partyRows = parties.map((party) => {
    const declaredValue = declaredVotes.get(party) ?? null;
    const notionalValue = notionalVotes.get(party) ?? null;
    return { party, declaredVotes: declaredValue, notionalVotes: notionalValue,
      change: Number.isFinite(declaredValue) && Number.isFinite(notionalValue)
        ? declaredValue - notionalValue : null };
  }).sort((a, b) => Math.max(b.declaredVotes || 0, b.notionalVotes || 0)
    - Math.max(a.declaredVotes || 0, a.notionalVotes || 0) || a.party.localeCompare(b.party, 'en-GB'));

  return { status: 'ready', boundarySetId, declared, notional, partyRows,
    declaredWinner, notionalWinner, winnerPartyChanged, majorityDifference };
}

function descriptorType(descriptor) {
  return descriptor?.resultType || (descriptor?.isNotional ? 'published notional model' : 'declared result');
}

function sourceFields(source, descriptor) {
  return [source?.name || descriptor?.sourceName || '', source?.url || descriptor?.sourceUrl || '',
    source?.license || source?.licence || descriptor?.sourceLicense || ''];
}

/** Build a source-attributed newsroom CSV from a ready, exactly paired dossier. */
export function makeConstituencyDossierCsv({ dossier, seat, release, declaredDescriptor, notionalDescriptor,
  declaredSource = null, notionalSource = null }) {
  if (dossier?.status !== 'ready') return { headers: CONSTITUENCY_DOSSIER_CSV_HEADERS, rows: [] };
  const declaredAttribution = sourceFields(declaredSource, declaredDescriptor);
  const notionalAttribution = sourceFields(notionalSource, notionalDescriptor);
  const caveat = '2019 is a published notional estimate on 2024 boundaries, not a declared result; exact party labels only; missing values are blank, not zero.';
  const shared = [seat?.name || '', seat?.gss || seat?.id || '', dossier.boundarySetId,
    release?.releaseId || '', release?.contentHash || '', CONSTITUENCY_DOSSIER_METHOD_VERSION];
  const metadata = [...declaredAttribution, ...notionalAttribution, caveat];
  const rows = [];
  const add = (record) => rows.push([
    record.recordType, ...shared, record.series, record.resultType, record.winnerParty || '',
    record.priorWinnerParty || '', record.winnerPartyChanged ?? '', record.priorMajority ?? '',
    record.majorityDifference ?? '', record.candidateName || '', record.party || '', record.votes ?? '', record.share ?? '',
    record.majority ?? '', record.turnout ?? '', record.electorate ?? '', record.validVotes ?? '',
    record.notionalVotes ?? '', record.difference ?? '', ...metadata,
  ]);

  add({ recordType: 'seat-summary', series: declaredDescriptor?.label || '2024',
    resultType: descriptorType(declaredDescriptor), winnerParty: dossier.declared.partyGroup || dossier.declared.party,
    majority: dossier.declared.majority, share: dossier.declared.winnerShare, turnout: dossier.declared.turnout,
    electorate: dossier.declared.electorate, validVotes: dossier.declared.validVotes });
  add({ recordType: 'seat-summary', series: notionalDescriptor?.label || '2019 notional',
    resultType: descriptorType(notionalDescriptor), winnerParty: dossier.notional.partyGroup || dossier.notional.party,
    majority: dossier.notional.majority, share: dossier.notional.winnerShare, turnout: dossier.notional.turnout,
    electorate: dossier.notional.electorate, validVotes: dossier.notional.validVotes });
  add({ recordType: 'seat-change-summary', series: `${notionalDescriptor?.label || '2019 notional'} → ${declaredDescriptor?.label || '2024'}`,
    resultType: 'same-boundary source comparison', winnerParty: dossier.declaredWinner,
    priorWinnerParty: dossier.notionalWinner, winnerPartyChanged: dossier.winnerPartyChanged,
    priorMajority: dossier.notional.majority, majority: dossier.declared.majority,
    majorityDifference: dossier.majorityDifference });
  for (const candidate of dossier.declared.candidates || []) {
    add({ recordType: 'declared-candidate', series: declaredDescriptor?.label || '2024',
      resultType: 'declared candidate result', winnerParty: dossier.declared.partyGroup || dossier.declared.party,
      candidateName: candidate.name, party: candidate.party || candidate.partyGroup,
      votes: candidate.votes, share: candidate.share });
  }
  for (const row of dossier.partyRows) {
    add({ recordType: 'party-total-comparison', series: `${notionalDescriptor?.label || '2019 notional'} → ${declaredDescriptor?.label || '2024'}`,
      resultType: 'exact-label party totals', party: row.party, votes: row.declaredVotes,
      notionalVotes: row.notionalVotes, difference: row.change });
  }
  return { headers: CONSTITUENCY_DOSSIER_CSV_HEADERS, rows };
}
