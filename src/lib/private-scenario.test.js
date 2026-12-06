import { describe, expect, it } from 'vitest';
import { redactPrivateScenarioFromShare } from './private-scenario';

describe('private scenario sharing', () => {
  it('keeps private saved state out of public query links', () => {
    const privateState = {
      view: 'lab',
      scenario: { method: 'private-scenario', requestedShares: { Example: 0.4 } },
      lab: { releaseId: 'private-release', modelVersion: 'private-model' },
      swingParty: 'Example',
      swing: 4,
      projection: true,
    };
    const safeState = redactPrivateScenarioFromShare(privateState, true);
    expect(safeState).toMatchObject({
      view: 'lab', scenario: null, lab: null, swingParty: null, swing: null, projection: false,
    });
    expect(safeState.scenario).toBeNull();
    expect(safeState.lab).toBeNull();
  });

  it('leaves ordinary public share links unchanged', () => {
    const state = { view: 'scenario', scenario: { method: 'public' } };
    expect(redactPrivateScenarioFromShare(state, false)).toBe(state);
  });
});
