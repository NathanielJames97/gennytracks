export function redactPrivateScenarioFromShare(state, isPrivate) {
  if (!isPrivate) return state;
  return {
    // Construct a new, minimal public location. New research fields must
    // never become shareable by accident when the state model expands.
    view: ['seat', 'history'].includes(state.view) ? 'overview' : state.view,
    swingParty: null,
    swing: null,
    scenario: null,
    lab: null,
    projection: false,
  };
}
