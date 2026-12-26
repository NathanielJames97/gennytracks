import { num, pct, pctAdaptive } from './analysis.js';
import { canonicalPartyName } from './parties.mjs';

export { FILTER_KEYS, OUTCOMES, ORDER, SEARCH_FIELDS, readExplorerFilters } from './explorer-filters.mjs';

export const PALETTE = {
  Labour: '#e83752', Conservative: '#2979d4', 'Liberal Democrats': '#f6a122',
  'Scottish National': '#f6d346', 'Sinn Féin': '#13705e', 'Reform UK': '#16b8ca',
  Independent: '#909aa8', Green: '#58a544', 'Plaid Cymru': '#208d79',
  'Democratic Unionist': '#ae5446', 'Social Democratic and Labour': '#78ae3e',
  Speaker: '#617087', 'Ulster Unionist': '#67addd', Alliance: '#f5cd44',
  'Traditional Unionist Voice': '#594386',
};
export function partyInk(name, fallback) {
  return Object.hasOwn(PALETTE, name) ? PALETTE[name] : fallback || '#7b8796';
}

export function electionTitle(election) {
  if (election?.isNotional) return election.year + ' notional results';
  return (election?.year || election?.label) + ' general election';
}

export function electionDate(election) {
  return election?.date && !election.isNotional
    ? new Date(election.date).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })
    : election?.boundaryLabel;
}

export function normalise(text) {
  return String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/['’]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function matchesWords(value, query) {
  const words = normalise(value).split(' ');
  return normalise(query).split(' ').every((term) => words.some((word) => word.startsWith(term)));
}

export function seatSearchIndex(seats) {
  return seats.map((seat) => ({
    id: seat.id,
    place: normalise([seat.name, seat.gss, seat.id, seat.areaCode].join(' ')).split(' '),
    people: (seat.candidates?.some((row) => row.name) ? seat.candidates : [{ name: seat.member }])
      .filter((person) => person.name).map((person) => ({ person, words: normalise(person.name).split(' ') })),
    area: normalise([seat.region, seat.country, seat.partyGroup, seat.firstPartyAbbrev].join(' ')).split(' '),
  }));
}

// "Hull" is also a candidate surname. Show the place matches first in automatic
// mode and expose candidate hits as a separate choice, never silently mix them.
export function searchSeats(index, query, field = 'auto') {
  const terms = normalise(query).split(' ');
  if (!terms[0]) return { ids: null, places: new Set(), candidates: new Map(), kind: '' };
  const match = (words) => terms.every((term) => words.some((word) => word.startsWith(term)));
  const places = new Set();
  const areas = new Set();
  const candidates = new Map();
  for (const entry of index) {
    if (match(entry.place)) places.add(entry.id);
    if (match(entry.area)) areas.add(entry.id);
    const people = entry.people.filter((row) => match(row.words)).map((row) => row.person);
    if (people.length) candidates.set(entry.id, people);
  }
  const kind = field !== 'auto' ? field : places.size ? 'places' : areas.size ? 'areas' : 'candidates';
  return { ids: kind === 'places' ? places : kind === 'areas' ? areas : new Set(candidates.keys()), kind, places, candidates };
}

export function partyShare(seat, party) {
  if (!party) return null;
  if (seat.simulatedCandidates?.length) {
    const projected = seat.simulatedCandidates.filter((row) => canonicalPartyName(row.party) === party);
    return projected.length ? projected.reduce((sum, row) => sum + row.share, 0) : null;
  }
  const rows = (seat.partyTotals?.length ? seat.partyTotals : seat.candidates || [])
    .filter((row) => canonicalPartyName(row.partyGroup || row.party) === party);
  if (!rows.length || !seat.validVotes || rows.some((row) => !Number.isFinite(row.votes))) return null;
  return rows.reduce((sum, row) => sum + row.votes, 0) / seat.validVotes;
}

export function metricValue(seat, mode) {
  if (mode?.startsWith('census:')) return seat.census?.[mode.slice(7)];
  if (mode === 'share') return seat.winnerShare;
  if (mode === 'winner') return seat.partyGroup;
  if (mode === 'swing') return seat.resultType === 'gain' ? seat.gainedFrom : seat.resultType;
  return seat[mode];
}
export function metricText(seat, mode, metric) {
  const value = metricValue(seat, mode);
  if (mode === 'winner') return value || '—';
  if (mode === 'swing') return seat.result || '—';
  if (mode === 'majority' || metric?.unit === 'people') return num(value);
  return mode === 'share' ? pctAdaptive(value) : pct(value);
}

function between(value, lo, hi, scale = 1) {
  if (!lo && !hi) return true;
  return Number.isFinite(value) && (!lo || value >= Number(lo) / scale) && (!hi || value <= Number(hi) / scale);
}

export function selectSeats(seats, { party, region, search, filters = {}, metric, mode }) {
  const { outcome, minVotes, maxVotes, minTurnout, maxTurnout, support, minShare, maxShare,
    measure, minimum, maximum, order = 'name', desc } = filters;
  const filtered = seats.filter((s) => (!party || s.partyGroup === party)
    && (!region || s.region === region || s.country === region)
    && (!search?.ids || search.ids.has(s.id))
    && (!outcome || s.resultType === outcome)
    && between(s.majority, minVotes, maxVotes)
    && between(s.turnout, minTurnout, maxTurnout, 100)
    && (!support || between(partyShare(s, support), minShare || '0', maxShare, 100))
    && (!measure || between(s.census?.[measure], minimum || '0', maximum, metric?.unit === 'people' ? 1 : 100)));
  const value = (seat) => order === 'metric' ? metricValue(seat, mode)
    : order === 'support' ? partyShare(seat, support) : seat[order];
  const keyById = new Map(filtered.map((s) => [s.id, value(s)]));
  return filtered.sort((a, b) => {
    const aKey = keyById.get(a.id);
    const bKey = keyById.get(b.id);
    // Missing values stay last, even when reversing the sort.
    if ((aKey == null) !== (bKey == null)) return aKey == null ? 1 : -1;
    const delta = typeof aKey === 'string' ? aKey.localeCompare(bKey, 'en-GB') : aKey - bKey;
    return (desc ? -delta : delta) || a.name.localeCompare(b.name, 'en-GB');
  });
}

export function summariseSeats(seats, summary, projected = false) {
  const rows = new Map();
  const colours = new Map([...(summary?.voteShare || []), ...(summary?.parties || [])].map((row) => [row.party, row.colour]));
  const getParty = (party) => {
    if (!rows.has(party)) rows.set(party, { party, seats: 0, votes: 0, colour: partyInk(party, colours.get(party)) });
    return rows.get(party);
  };
  let electorate = 0;
  let votes = 0;
  let gains = 0;
  let complete = true;
  for (const seat of seats) {
    const winner = getParty(seat.partyGroup);
    winner.seats++;
    if (seat.resultType === 'gain') gains++;
    electorate += seat.electorate;
    votes += seat.validVotes;
    const ballots = projected && seat.simulatedCandidates?.length
      ? seat.simulatedCandidates : seat.partyTotals?.length ? seat.partyTotals : seat.candidates;
    if (!ballots?.length) complete = false;
    for (const row of ballots || []) {
      const count = projected && seat.simulatedCandidates?.length ? row.share * seat.validVotes : row.votes;
      if (Number.isFinite(count)) getParty(canonicalPartyName(row.partyGroup || row.party)).votes += count;
      else complete = false;
    }
  }
  const parties = [...rows.values()].map((row) => ({ ...row, share: complete && votes > 0 ? row.votes / votes : null }))
    .sort((a, b) => b.seats - a.seats || b.votes - a.votes || a.party.localeCompare(b.party));
  return { parties, total: seats.length, votes, turnout: electorate > 0 ? votes / electorate : null, gains, electorate };
}
