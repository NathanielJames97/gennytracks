import { saveKind, validResearch } from '../../src/lib/saved-research.mjs';

const STATE_KEYS = new Set([
  'election', 'mode', 'party', 'region', 'seat', 'view', 'compare', 'q',
  'swingParty', 'swing', 'projection', 'scenario', 'scenarioMethod',
  'scenarioEligibility', 'compareArea', 'compareChanges', 'compareQuery',
  'compareSort', 'compareCompatible', 'compareSeats', 'lab', 'dataRelease',
  'dataHash', 'methodVersion', 'newsroomMethodVersion', 'researchDraft',
]);

export function validSavedState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
  if (saveKind(state)) return validResearch(state);
  if (Object.keys(state).some((key) => !STATE_KEYS.has(key))) return false;
  if (state.election !== undefined && typeof state.election !== 'string') return false;
  if (state.view === 'lab') {
    return Boolean(state.lab && typeof state.lab === 'object'
      && typeof state.lab.releaseId === 'string'
      && typeof state.lab.modelVersion === 'string'
      && typeof state.lab.assumptionSetId === 'string');
  }
  return Boolean(state.view === 'scenario' && state.scenario && typeof state.scenario === 'object'
    && typeof state.scenario.method === 'string');
}

export function releasePin(state) {
  const kind = saveKind(state);
  if (kind === 'explore' || kind === 'census') return state.dataRelease + '/' + state.dataHash + '/' + kind + '-v1';
  if (kind === 'comparison') return state.dataRelease + '/' + state.dataHash + '/' + state.methodVersion;
  if (state.view === 'lab') return state.lab.releaseId + '/' + state.lab.modelVersion + '/' + state.lab.assumptionSetId;
  if (state.view === 'compare') return `${state.dataRelease}/${state.dataHash}/${state.methodVersion}/${state.newsroomMethodVersion || 'sourced-newsroom-pack-v1'}`;
  return String(state.scenario.methodVersion || state.scenario.method);
}
