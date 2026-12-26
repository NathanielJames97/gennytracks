import { canonicalPartyName } from './parties.mjs';
import { RESEARCH_METHODS } from './research-methods.mjs';

export const ELECTION_LAB_RELEASE_ID = 'gennytracks-election-lab-v1';
export const ELECTION_LAB_MODEL_VERSION = RESEARCH_METHODS.electionLab;

export const ELECTION_LAB_ASSUMPTIONS = [
  '2024 candidate vote totals are held fixed and summed into regional party lists.',
  'The nine English regions, Wales, Scotland, and Northern Ireland each allocate their own 2024 seat total.',
  'Each named independent candidate is a separate one-candidate list in their own region; independent seats are grouped only in the national summary.',
  'There is no threshold. Exact quotient ties go to the alphabetically earlier list label (en-GB), then the stable list ID.',
  'This counterfactual does not change turnout, candidates, votes, boundaries, or campaign behaviour.',
];

const ENGLAND_REGION_ORDER = [
  'North East', 'North West', 'Yorkshire and The Humber', 'East Midlands', 'West Midlands',
  'East of England', 'London', 'South East', 'South West',
];
const REGION_ORDER = [...ENGLAND_REGION_ORDER, 'Wales', 'Scotland', 'Northern Ireland'];

export function normalizedRegion(seat) {
  if (seat.country === 'Northern Ireland' || seat.countryCode === 'NI') return 'Northern Ireland';
  if (seat.country === 'Wales') return 'Wales';
  if (seat.country === 'Scotland') return 'Scotland';
  const region = String(seat.region || '').trim();
  if (!region) throw new Error(`A region is missing for ${seat.name || seat.id || 'a 2024 seat'}.`);
  if (region === 'Eastern') return 'East of England';
  if (region.toLowerCase() === 'yorkshire and the humber') return 'Yorkshire and The Humber';
  if (!ENGLAND_REGION_ORDER.includes(region)) {
    throw new Error(`Unrecognised 2024 England region “${region}” for ${seat.name || seat.id}.`);
  }
  return region;
}

function canonicalCandidateParty(candidate, seat) {
  const sourceName = candidate?.partyGroup || candidate?.partyOfficial || candidate?.party;
  if (typeof sourceName !== 'string' || !sourceName.trim()) {
    throw new Error(`A candidate party label is missing for ${seat.name || seat.id}; missing is not “Independent”.`);
  }
  return canonicalPartyName(sourceName.trim());
}

function compareQuotients(a, b) {
  // Compare a.votes/(a.allocated+1) with b.votes/(b.allocated+1) exactly.
  // The fixed 2024 vote counts and regional seat numbers are safely below the
  // integer precision limit for these cross-products.
  const left = a.votes * (b.allocated + 1);
  const right = b.votes * (a.allocated + 1);
  if (left !== right) return left > right ? -1 : 1;
  return a.label.localeCompare(b.label, 'en-GB') || a.id.localeCompare(b.id, 'en-GB');
}

/** Allocate a region's seats with the D’Hondt highest-averages rule. */
export function allocateDhondt(lists, seatCount, onAward) {
  if (!Array.isArray(lists)) throw new TypeError('D’Hondt lists must be an array.');
  if (!Number.isSafeInteger(seatCount) || seatCount < 0) throw new RangeError('Seat count must be a non-negative integer.');
  const ids = new Set();
  const allocatedLists = lists.map((list) => {
    if (!list?.id || typeof list.label !== 'string' || !list.label.trim()) throw new Error('Every list needs a stable ID and display label.');
    if (ids.has(list.id)) throw new Error(`Duplicate list ID “${list.id}”.`);
    ids.add(list.id);
    if (!Number.isSafeInteger(list.votes) || list.votes < 0) throw new Error(`Invalid or missing votes for ${list.label}; missing is not zero.`);
    return { ...list, allocated: 0 };
  });
  if (seatCount > 0 && !allocatedLists.some((list) => list.votes > 0)) {
    throw new Error('Cannot allocate seats because every list has zero recorded votes.');
  }

  for (let seat = 0; seat < seatCount; seat += 1) {
    const winner = allocatedLists.filter((list) => list.votes > 0).sort(compareQuotients)[0];
    if (!winner) throw new Error('No positive-vote list remains for the next seat.');
    // The explainer follows the exact awards, including the documented tie break.
    winner.allocated += 1;
    onAward?.({ seat: seat + 1, id: winner.id, label: winner.label, votes: winner.votes, divisor: winner.allocated });
  }
  return allocatedLists.map(({ allocated, ...list }) => ({ ...list, seats: allocated }));
}

function listForCandidate(seat, candidate, candidateIndex) {
  const party = canonicalCandidateParty(candidate, seat);
  const votes = candidate.votes;
  if (!Number.isSafeInteger(votes) || votes < 0) {
    throw new Error(`Candidate votes are missing or invalid for ${seat.name || seat.id}; missing is not zero.`);
  }
  if (party !== 'Independent') return { id: `party:${party}`, label: party, party, votes };
  const candidateName = String(candidate.name || '').trim() || `unnamed candidate ${candidateIndex + 1}`;
  return {
    id: `independent:${seat.id}:${candidateIndex}:${candidateName}`,
    label: `Independent · ${candidateName} — ${seat.name || seat.id}`,
    party,
    candidate: candidateName,
    constituency: seat.name || seat.id,
    votes,
  };
}

/**
 * Compare the declared 2024 FPTP result with a fixed-vote regional list
 * counterfactual. Votes stay within their published 2024 constituency and are
 * summed into regional lists; this function does not predict vote movement.
 */
export function modelFixedVoteDhondt(results) {
  if (!Array.isArray(results) || results.length === 0) throw new Error('2024 declared constituency results are required.');
  const regions = new Map();
  const nationalVotes = new Map();
  const fptpSeats = new Map();
  let totalValidVotes = 0;

  results.forEach((seat) => {
    if (!seat?.id || !seat.name) throw new Error('Every 2024 result row needs a constituency ID and name.');
    if (!Number.isSafeInteger(seat.validVotes) || seat.validVotes < 0) {
      throw new Error(`Published valid votes are missing or invalid for ${seat.name}; missing is not zero.`);
    }
    const regionName = normalizedRegion(seat);
    if (!regions.has(regionName)) regions.set(regionName, { name: regionName, seats: 0, validVotes: 0, lists: new Map() });
    const region = regions.get(regionName);
    region.seats += 1;
    region.validVotes += seat.validVotes;
    totalValidVotes += seat.validVotes;

    const candidates = seat.candidates;
    if (!Array.isArray(candidates) || (seat.validVotes > 0 && !candidates.length)) {
      throw new Error(`Named candidate vote rows are missing for ${seat.name}; the 2024 FPTP counterfactual cannot be built from incomplete votes.`);
    }
    let seatCandidateVotes = 0;
    candidates.forEach((candidate, index) => {
      const list = listForCandidate(seat, candidate, index);
      seatCandidateVotes += list.votes;
      nationalVotes.set(list.party, (nationalVotes.get(list.party) || 0) + list.votes);
      const existing = region.lists.get(list.id);
      if (existing) existing.votes += list.votes;
      else region.lists.set(list.id, { ...list });
    });
    if (seatCandidateVotes !== seat.validVotes) {
      throw new Error(`${seat.name} candidate votes sum to ${seatCandidateVotes}, not the published ${seat.validVotes}.`);
    }

    const winnerParty = seat.partyGroup || seat.firstParty;
    if (typeof winnerParty !== 'string' || !winnerParty.trim()) {
      throw new Error(`The declared FPTP winner party is missing for ${seat.name}.`);
    }
    const party = canonicalPartyName(winnerParty);
    fptpSeats.set(party, (fptpSeats.get(party) || 0) + 1);
  });

  if ([...nationalVotes.values()].reduce((sum, votes) => sum + votes, 0) !== totalValidVotes) {
    throw new Error('National party vote totals do not reconcile to the 2024 valid-vote total.');
  }
  if ([...fptpSeats.values()].reduce((sum, seats) => sum + seats, 0) !== results.length) {
    throw new Error('Declared FPTP winner seats do not reconcile to the included 2024 constituencies.');
  }

  const regionResults = [...regions.values()]
    .sort((a, b) => REGION_ORDER.indexOf(a.name) - REGION_ORDER.indexOf(b.name))
    .map((region) => {
      const allocations = allocateDhondt([...region.lists.values()], region.seats)
        .map((list) => ({ ...list, voteShare: region.validVotes ? list.votes / region.validVotes : null }))
        .sort((a, b) => b.seats - a.seats || b.votes - a.votes || a.label.localeCompare(b.label, 'en-GB'));
      const allocatedSeats = allocations.reduce((sum, list) => sum + list.seats, 0);
      if (allocatedSeats !== region.seats) throw new Error(`${region.name} D’Hondt seats do not match its 2024 seat count.`);
      return {
        name: region.name,
        seats: region.seats,
        allocatedSeats,
        validVotes: region.validVotes,
        allocations,
      };
    });
  const dhondtSeats = new Map();
  const independentLists = [];
  regionResults.forEach((region) => region.allocations.forEach((list) => {
    if (list.party === 'Independent') independentLists.push({ ...list, region: region.name });
    dhondtSeats.set(list.party, (dhondtSeats.get(list.party) || 0) + list.seats);
  }));
  const totalAllocatedSeats = regionResults.reduce((sum, region) => sum + region.allocatedSeats, 0);
  if (totalAllocatedSeats !== results.length) throw new Error('Regional list allocations do not add up to the FPTP seat total.');

  const partyNames = new Set([...nationalVotes.keys(), ...fptpSeats.keys(), ...dhondtSeats.keys()]);
  const parties = [...partyNames].map((party) => ({
    party,
    votes: nationalVotes.get(party) || 0,
    voteShare: totalValidVotes ? (nationalVotes.get(party) || 0) / totalValidVotes : 0,
    fptpSeats: fptpSeats.get(party) || 0,
    dhondtSeats: dhondtSeats.get(party) || 0,
    seatChange: (dhondtSeats.get(party) || 0) - (fptpSeats.get(party) || 0),
    independentListCount: party === 'Independent' ? independentLists.length : 0,
  })).sort((a, b) => b.dhondtSeats - a.dhondtSeats || b.fptpSeats - a.fptpSeats || b.votes - a.votes || a.party.localeCompare(b.party, 'en-GB'));

  return {
    totalSeats: results.length,
    totalAllocatedSeats,
    totalValidVotes,
    regions: regionResults,
    parties,
    independentLists,
  };
}

function aggregatePublishedResults(bundle) {
  if (!bundle || !Array.isArray(bundle.results)) throw new Error('A frozen election result bundle is missing.');
  const votes = new Map();
  const seats = new Map();
  let validVotes = 0;
  for (const seat of bundle.results) {
    if (!Number.isSafeInteger(seat.validVotes) || seat.validVotes < 0) {
      throw new Error(`${bundle.electionId} valid votes are missing for ${seat.name}; missing is not zero.`);
    }
    validVotes += seat.validVotes;
    const winningParty = seat.partyGroup || seat.firstParty;
    if (!winningParty) throw new Error(`${bundle.electionId} winning party is missing for ${seat.name}.`);
    const winner = canonicalPartyName(winningParty);
    seats.set(winner, (seats.get(winner) || 0) + 1);
    const voteRows = bundle.electionId === '2019-notional-2024' ? seat.partyTotals : seat.candidates;
    if (!Array.isArray(voteRows) || !voteRows.length) throw new Error(`${bundle.electionId} party vote rows are missing for ${seat.name}.`);
    const seatVotes = voteRows.reduce((sum, row) => {
      const sourceParty = row.partyGroup || row.partyOfficial || row.party;
      if (!sourceParty || !Number.isSafeInteger(row.votes) || row.votes < 0) {
        throw new Error(`${bundle.electionId} has incomplete party votes for ${seat.name}.`);
      }
      const party = canonicalPartyName(sourceParty);
      votes.set(party, (votes.get(party) || 0) + row.votes);
      return sum + row.votes;
    }, 0);
    if (seatVotes !== seat.validVotes) throw new Error(`${bundle.electionId} vote rows do not reconcile for ${seat.name}.`);
  }
  if ([...votes.values()].reduce((sum, count) => sum + count, 0) !== validVotes) {
    throw new Error(`${bundle.electionId} party votes do not reconcile to valid votes.`);
  }
  return { votes, seats, validVotes };
}

/** Compare the two published snapshots by their shared 2024 constituency code. */
export function compare2019NotionalWith2024(notionalBundle, declaredBundle) {
  if (notionalBundle?.electionId !== '2019-notional-2024' || declaredBundle?.electionId !== '2024') {
    throw new Error('The comparison requires the published 2019 notional snapshot and declared 2024 results.');
  }
  const notionalIds = notionalBundle.results.map((seat) => seat.id).sort();
  const declaredIds = declaredBundle.results.map((seat) => seat.id).sort();
  if (!notionalIds.length || notionalIds.length !== declaredIds.length
    || notionalIds.some((id, index) => id !== declaredIds[index])) {
    throw new Error('The 2019 notional and declared 2024 rows do not cover the same constituency codes.');
  }
  const oldTotals = aggregatePublishedResults(notionalBundle);
  const currentTotals = aggregatePublishedResults(declaredBundle);
  const parties = new Set([...oldTotals.votes.keys(), ...currentTotals.votes.keys(), ...oldTotals.seats.keys(), ...currentTotals.seats.keys()]);
  return [...parties].map((party) => {
    const oldVotes = oldTotals.votes.get(party) || 0;
    const currentVotes = currentTotals.votes.get(party) || 0;
    const oldShare = oldTotals.validVotes ? oldVotes / oldTotals.validVotes : null;
    const currentShare = currentTotals.validVotes ? currentVotes / currentTotals.validVotes : null;
    const oldSeats = oldTotals.seats.get(party) || 0;
    const currentSeats = currentTotals.seats.get(party) || 0;
    return {
      party,
      notional2019Votes: oldVotes,
      notional2019VoteShare: oldShare,
      notional2019Seats: oldSeats,
      declared2024Votes: currentVotes,
      declared2024VoteShare: currentShare,
      declared2024Seats: currentSeats,
      seatChange: currentSeats - oldSeats,
    };
  }).sort((a, b) => b.declared2024Seats - a.declared2024Seats || b.declared2024Votes - a.declared2024Votes || a.party.localeCompare(b.party, 'en-GB'));
}
