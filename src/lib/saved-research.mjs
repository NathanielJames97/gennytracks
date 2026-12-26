import { readExplorerFilters } from './explorer-filters.mjs';
import { PARTY_TOTALS_STATE, RESEARCH_METHODS } from './research-methods.mjs';

// A saved view is portable between this browser and a private account.
// Validate the same narrow fields in both places, including on restore.
const COMMON = ['view', 'election', 'compareSeats', 'dataRelease', 'dataHash', 'note'];
const EXPLORER = new Set([...COMMON, 'q', 'mode', 'party', 'region', 'seat', 'filters', 'resultMeasure']);
const COMPARISON = new Set([...COMMON, 'compare', 'compareView', 'compareMeasure', 'compareArea',
  'compareChanges', 'compareQuery', 'compareSort', 'compareCompatible', 'methodVersion',
  'newsroomMethodVersion', 'researchDraft']);
const DRAFT = ['headline', 'angle', 'verificationNotes', 'question', 'caption', 'altText'];
const safeId = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(value);
const text = (value, length) => typeof value === 'string' && value.length <= length;
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const only = (data, keys) => Object.keys(data).every((key) => keys.has(key));

export function saveKind(state) {
  if (state?.view === 'compare') return ['overview', 'seats'].includes(state.compareView) ? 'comparison' : 'brief';
  if (['overview', 'list', 'seat', 'history'].includes(state?.view)) return 'explore';
  if (['census', 'correlate'].includes(state?.view)) return 'census';
  return null;
}

function validExplorer(state) {
  if (!only(state, EXPLORER) || !object(state.filters)) return false;
  const canonical = readExplorerFilters(state.filters);
  const result = state.resultMeasure;
  return (['seat', 'history'].includes(state.view) ? safeId(state.seat) : state.seat == null)
    && (state.region == null || text(state.region, 120))
    && (state.party == null || text(state.party, 120))
    && text(state.q, 250)
    && text(state.mode, 100) && /^(?:winner|share|swing|majority|turnout|census:[a-zA-Z0-9_-]+)$/.test(state.mode)
    && (state.view === 'correlate'
      ? text(result, 126) && /^(?:turnout|winnerShare|majorityShare|share:[^\r\n]+)$/.test(result)
      : result === undefined)
    && Object.entries(state.filters).every(([key, value]) => Object.hasOwn(canonical, key) && canonical[key] === value);
}

function validComparison(state) {
  if (!only(state, COMPARISON) || !safeId(state.compare) || state.election === state.compare) return false;
  const { researchDraft: draft, compareView: view = 'brief', methodVersion: method } = state;
  if (![undefined, 'seats', 'votes'].includes(state.compareMeasure)
    || ![undefined, '0', '1'].includes(state.compareChanges)
    || ![undefined, '0', '1'].includes(state.compareCompatible)
    || ![undefined, 'name', 'margin', 'turnout'].includes(state.compareSort)
    || (state.compareArea !== undefined && !text(state.compareArea, 120))
    || (state.compareQuery !== undefined && !text(state.compareQuery, 250))) return false;
  if (view === 'overview' || view === 'seats') {
    return !Object.hasOwn(state, 'researchDraft') && state.newsroomMethodVersion === undefined
      && (method === RESEARCH_METHODS.comparison || (view === 'overview' && method === PARTY_TOTALS_STATE
        && state.compareSeats.length === 0 && state.compareCompatible !== '1'));
  }
  return Boolean(view === 'brief' && method === RESEARCH_METHODS.comparison && state.compareSeats.length >= 2
    && (state.newsroomMethodVersion === undefined || state.newsroomMethodVersion === RESEARCH_METHODS.newsroomPack)
    && object(draft) && Object.entries(draft).every(([key, value]) =>
      DRAFT.includes(key) && text(value, key === 'headline' ? 180 : 1000)));
}

export function validResearch(state) {
  const ids = state?.compareSeats;
  return Boolean(object(state) && saveKind(state) && safeId(state.election) && safeId(state.dataRelease)
    && typeof state.dataHash === 'string' && /^[a-f0-9]{64}$/.test(state.dataHash)
    && (state.note === undefined || text(state.note, 2000))
    && Array.isArray(ids) && ids.length <= 5 && ids.every(safeId) && new Set(ids).size === ids.length
    && (state.view === 'compare' ? validComparison(state) : validExplorer(state)));
}
