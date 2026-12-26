import { organisationsEnabled, organisationEntitled } from './organisation-entitlements.js';
import { PLAN_ORDER, planAllows } from '../../src/lib/billing-plans.mjs';

// Only an explicitly configured, nonproduction preview may use the sandbox.
// Never open real billing merely by deploying this release.
export function billingEnabled(request, env) {
  if (env?.BILLING_MODE !== 'sandbox' || !env.BILLING_TEST_ORIGIN) return false;
  try {
    const origin = new URL(request.url).origin;
    const allowed = new URL(env.BILLING_TEST_ORIGIN);
    if (allowed.origin !== origin || allowed.protocol !== 'https:') return false;
    return allowed.hostname.endsWith('.gennytracks.pages.dev');
  } catch { return false; }
}
export function configuredPrices(env) {
  return { plus: env.STRIPE_PLUS_PRICE_ID, pro: env.STRIPE_PRO_PRICE_ID, institutional: env.STRIPE_INSTITUTIONAL_PRICE_ID };
}
export function billingReady(request, env) {
  const prices = Object.values(configuredPrices(env));
  return billingEnabled(request, env) && /^rk_test_/.test(env.STRIPE_SECRET_KEY || '')
    && /^whsec_/.test(env.STRIPE_WEBHOOK_SECRET || '') && prices.every(id => /^price_/.test(id || ''))
    && new Set(prices).size === prices.length && /^bpc_/.test(env.STRIPE_PORTAL_CONFIGURATION_ID || '');
}
export function tierForPrice(env, price) {
  if (typeof price !== 'string' || !price.startsWith('price_')) return null;
  const matches = Object.entries(configuredPrices(env)).filter(([, value]) => value === price);
  return matches.length === 1 ? matches[0][0] : null;
}
export async function paidPlan(db, subject, now = Math.floor(Date.now() / 1000)) {
  if (!subject) return { tier: 'free', status: 'none', paidUntil: null };
  const hold = await db.prepare('SELECT charge_id FROM billing_risk_holds WHERE subject = ?1 LIMIT 1').bind(subject).first();
  if (hold) return { tier: 'free', status: 'review_required', paidUntil: null };
  const { results } = await db.prepare(`
    SELECT tier, status, paid_until, cancel_at_period_end FROM billing_subscriptions
    WHERE subject = ?1 ORDER BY observed_at DESC
  `).bind(subject).all();
  const active = (results || []).filter(row => row.status === 'active' && row.paid_until > now)
    .sort((a, b) => PLAN_ORDER.indexOf(b.tier) - PLAN_ORDER.indexOf(a.tier));
  if (!active.length) return { tier: 'free', status: results?.[0]?.status || 'none', paidUntil: null };
  const row = active[0];
  return { tier: row.tier, status: 'active', paidUntil: row.paid_until, cancelAtPeriodEnd: !!row.cancel_at_period_end };
}
export async function featureAccess(request, env, subject, feature) {
  if (!billingEnabled(request, env)) return false;
  if (planAllows((await paidPlan(env.DB, subject)).tier, feature)) return true;
  return organisationsEnabled(env) && planAllows('institutional', feature) && await organisationEntitled(env.DB, subject);
}
