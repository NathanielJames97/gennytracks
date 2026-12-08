import { validSavedState } from './private-scenario-state.js';

const REVIEW_KEYS = Object.freeze([
  'election', 'compare', 'compareSeats', 'dataRelease', 'dataHash',
  'methodVersion', 'newsroomMethodVersion',
]);
const DRAFT_KEYS = Object.freeze(['headline', 'question', 'angle', 'verificationNotes', 'caption', 'altText']);

export function makeNewsroomReviewSnapshot(savedState, { includeEditorialDraft = false } = {}) {
  if (!validSavedState(savedState) || savedState.view !== 'compare') return null;
  const state = { view: 'compare' };
  for (const key of REVIEW_KEYS) state[key] = savedState[key];
  if (includeEditorialDraft) {
    state.researchDraft = Object.fromEntries(DRAFT_KEYS
      .filter((key) => typeof savedState.researchDraft?.[key] === 'string')
      .map((key) => [key, savedState.researchDraft[key]]));
  } else state.researchDraft = {};
  return { state, includesEditorialDraft: Boolean(includeEditorialDraft) };
}
