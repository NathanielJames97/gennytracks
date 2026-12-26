// Canonical filter values shared by URL replay, the explorer and private storage.
export const OUTCOMES = { gain: 'Gains', hold: 'Holds' };
export const SEARCH_FIELDS = { auto: 'All fields', places: 'Constituencies', candidates: 'Candidates' };
export const ORDER = {
  name: 'Constituency', partyGroup: 'Winning party', majority: 'Majority',
  majorityShare: 'Margin %', winnerShare: 'Winning share', turnout: 'Turnout',
  electorate: 'Electorate', validVotes: 'Valid votes', region: 'Region', member: 'Winner',
  metric: 'Map value', support: 'Party share',
};
export const FILTER_KEYS = [
  'searchIn', 'outcome', 'minVotes', 'maxVotes', 'minTurnout', 'maxTurnout',
  'support', 'minShare', 'maxShare', 'measure', 'minimum', 'maximum', 'order', 'desc',
];

function cleanNumber(value, maximum) {
  const text = String(value ?? '').trim();
  if (!/^\d{1,8}(?:\.\d{1,6})?$/.test(text) || +text > maximum) return '';
  return String(Number(text));
}

export function readExplorerFilters(input = {}) {
  const values = {};
  for (const key of FILTER_KEYS) {
    const value = input[key];
    if (!value || typeof value !== 'string') continue;
    if (key === 'order') {
      if (Object.hasOwn(ORDER, value) && value !== 'name') values.order = value;
    } else if (key === 'desc') {
      if (value === '1') values.desc = '1';
    } else if (key === 'searchIn') {
      if (Object.hasOwn(SEARCH_FIELDS, value) && value !== 'auto') values.searchIn = value;
    } else if (key === 'outcome') {
      if (Object.hasOwn(OUTCOMES, value)) values.outcome = value;
    } else if (key === 'support' || key === 'measure') {
      values[key] = value.slice(0, 120);
    } else {
      const number = cleanNumber(value, /Turnout|Share/.test(key) ? 100 : 99999999);
      if (number) values[key] = number;
    }
  }
  if (!values.support) { delete values.minShare; delete values.maxShare; }
  if (!values.measure) { delete values.minimum; delete values.maximum; }
  return values;
}
