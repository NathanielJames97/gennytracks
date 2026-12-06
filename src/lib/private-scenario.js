export function redactPrivateScenarioFromShare(state, isPrivate) {
  if (!isPrivate) return state;
  return {
    ...state,
    swingParty: null,
    swing: null,
    scenario: null,
    lab: null,
    projection: false,
  };
}
