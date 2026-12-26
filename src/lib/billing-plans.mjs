export const PLANS = Object.freeze({
  free: { name: 'Free', amount: 0, interval: null, description: 'Public election results, atlas and core comparisons.' },
  plus: { name: 'Plus', amount: 900, interval: 'month', description: 'Private research workspace and advanced individual analysis.' },
  pro: { name: 'Research Pro', amount: 2500, interval: 'month', description: 'Professional research projects and expanded analytical workflows.' },
  institutional: { name: 'Educational / Commercial', amount: 50000, interval: 'year', description: 'Annual organisation licence; contact for onboarding and contract scope.' },
});
export const PLAN_ORDER = ['free', 'plus', 'pro', 'institutional'];
export const FEATURE_MINIMUM = { privateResearch: 'plus', advancedScenario: 'plus', cohortAnalysis: 'pro', batchResearch: 'pro', reports: 'pro', organisationWorkspace: 'institutional' };
export function planAllows(plan, feature) {
  const minimum = FEATURE_MINIMUM[feature];
  return !!minimum && PLAN_ORDER.indexOf(plan) >= PLAN_ORDER.indexOf(minimum);
}
