const STATE_KEYS = new Set([
  'election', 'mode', 'party', 'region', 'seat', 'view', 'compare', 'q',
  'swingParty', 'swing', 'projection', 'scenario', 'scenarioMethod',
  'scenarioEligibility', 'compareArea', 'compareChanges', 'compareQuery',
  'compareSort', 'compareCompatible', 'compareSeats', 'lab', 'dataRelease',
  'dataHash', 'methodVersion', 'newsroomMethodVersion', 'researchDraft',
]);
const COMPARISON_METHOD_VERSION = 'same-boundary-comparison-v1';
const safeId = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(value);

export function validSavedState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
  if (Object.keys(state).some((key) => !STATE_KEYS.has(key))) return false;
  if (!['scenario', 'lab', 'compare'].includes(state.view)) return false;
  if (state.election !== undefined && typeof state.election !== 'string') return false;
  if (state.view === 'lab') {
    return Boolean(state.lab && typeof state.lab === 'object'
      && typeof state.lab.releaseId === 'string'
      && typeof state.lab.modelVersion === 'string'
      && typeof state.lab.assumptionSetId === 'string');
  }
  if (state.view === 'scenario') {
    return Boolean(state.scenario && typeof state.scenario === 'object'
      && typeof state.scenario.method === 'string');
  }
  const draft = state.researchDraft;
  return Boolean(safeId(state.election) && safeId(state.compare)
    && Array.isArray(state.compareSeats) && state.compareSeats.length >= 2 && state.compareSeats.length <= 5
    && state.compareSeats.every(safeId) && new Set(state.compareSeats).size === state.compareSeats.length
    && safeId(state.dataRelease) && state.dataRelease.length <= 120
    && typeof state.dataHash === 'string' && /^[a-f0-9]{64}$/.test(state.dataHash)
    && state.methodVersion === COMPARISON_METHOD_VERSION
    && (state.newsroomMethodVersion === undefined || state.newsroomMethodVersion === 'sourced-newsroom-pack-v2')
    && draft && typeof draft === 'object' && !Array.isArray(draft)
    && Object.keys(draft).every((key) => ['headline', 'angle', 'verificationNotes', 'question', 'caption', 'altText'].includes(key))
    && Object.values(draft).every((value) => value === undefined
      || (typeof value === 'string' && value.length <= 1000))
    && (draft.headline === undefined || draft.headline.length <= 180));
}

export function releasePin(state) {
  if (state.view === 'lab') return state.lab.releaseId + '/' + state.lab.modelVersion + '/' + state.lab.assumptionSetId;
  if (state.view === 'compare') return `${state.dataRelease}/${state.dataHash}/${state.methodVersion}/${state.newsroomMethodVersion || 'sourced-newsroom-pack-v1'}`;
  return String(state.scenario.methodVersion || state.scenario.method);
}
