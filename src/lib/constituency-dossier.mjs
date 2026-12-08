const asRows = (value) => Array.isArray(value) ? value
  : Array.isArray(value?.results) ? value.results : [];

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
  const parties = [...new Set([...declaredVotes.keys(), ...notionalVotes.keys()])];
  const partyRows = parties.map((party) => {
    const declaredValue = declaredVotes.get(party) ?? null;
    const notionalValue = notionalVotes.get(party) ?? null;
    return { party, declaredVotes: declaredValue, notionalVotes: notionalValue,
      change: Number.isFinite(declaredValue) && Number.isFinite(notionalValue)
        ? declaredValue - notionalValue : null };
  }).sort((a, b) => Math.max(b.declaredVotes || 0, b.notionalVotes || 0)
    - Math.max(a.declaredVotes || 0, a.notionalVotes || 0) || a.party.localeCompare(b.party, 'en-GB'));

  return { status: 'ready', boundarySetId, declared, notional, partyRows };
}
