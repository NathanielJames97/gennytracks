import { describe, expect, test } from 'vitest';
import { validSavedState } from '../../_lib/private-scenario-state.js';

const validStudy = () => ({
  view: 'compare',
  election: '2024',
  compare: '2019-notional-2024',
  compareSeats: ['E0001', 'S14000001', 'W07000001'],
  dataRelease: 'gtr-release-v1',
  dataHash: 'a'.repeat(64),
  methodVersion: 'same-boundary-comparison-v1',
  researchDraft: {
    question: 'What changed across these places?',
    caption: 'Reported result comparison',
    altText: 'A table comparing three places.',
  },
});

describe('private saved research state', () => {
  test('accepts a UK cross-nation comparison pinned to a release and method', () => {
    expect(validSavedState(validStudy())).toBe(true);
  });

  test('rejects incomplete, duplicate, malformed, or oversized study inputs', () => {
    expect(validSavedState({ ...validStudy(), compareSeats: ['E0001'] })).toBe(false);
    expect(validSavedState({ ...validStudy(), compareSeats: ['E0001', 'E0001'] })).toBe(false);
    expect(validSavedState({ ...validStudy(), dataHash: 'missing' })).toBe(false);
    expect(validSavedState({ ...validStudy(), researchDraft: { question: 'x'.repeat(1001) } })).toBe(false);
    expect(validSavedState({ ...validStudy(), owner: true })).toBe(false);
  });
});
