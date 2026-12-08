import { describe, expect, test } from 'vitest';
import { releasePin, validSavedState } from '../../_lib/private-scenario-state.js';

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
    headline: 'A cross-nation result brief',
    angle: 'Test the local pattern against the national headline.',
    verificationNotes: 'Confirm the published notional rows and winner margin.',
    caption: 'Reported result comparison',
    altText: 'A table comparing three places.',
  },
});

describe('private saved research state', () => {
  test('accepts a UK cross-nation comparison pinned to a release and method', () => {
    const state = { ...validStudy(), newsroomMethodVersion: 'sourced-newsroom-pack-v2' };
    expect(validSavedState(state)).toBe(true);
    expect(releasePin(state)).toContain('/sourced-newsroom-pack-v2');
  });

  test('keeps previously saved research drafts readable under the earlier newsroom method pin', () => {
    const legacy = {
      ...validStudy(),
      newsroomMethodVersion: undefined,
      researchDraft: { question: 'Earlier question', caption: 'Earlier caption', altText: 'Earlier description' },
    };
    expect(validSavedState(legacy)).toBe(true);
    expect(releasePin(legacy)).toContain('/sourced-newsroom-pack-v1');
  });

  test('rejects incomplete, duplicate, malformed, or oversized study inputs', () => {
    expect(validSavedState({ ...validStudy(), compareSeats: ['E0001'] })).toBe(false);
    expect(validSavedState({ ...validStudy(), compareSeats: ['E0001', 'E0001'] })).toBe(false);
    expect(validSavedState({ ...validStudy(), dataHash: 'missing' })).toBe(false);
    expect(validSavedState({ ...validStudy(), researchDraft: { question: 'x'.repeat(1001) } })).toBe(false);
    expect(validSavedState({ ...validStudy(), researchDraft: { headline: 'x'.repeat(181) } })).toBe(false);
    expect(validSavedState({ ...validStudy(), researchDraft: { privateRole: 'owner' } })).toBe(false);
    expect(validSavedState({ ...validStudy(), newsroomMethodVersion: 'unreviewed-method' })).toBe(false);
    expect(validSavedState({ ...validStudy(), owner: true })).toBe(false);
  });
});
