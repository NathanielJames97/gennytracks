import { json, requireDatabase, getSession, isOwnerSubject } from '../../_lib/access.js';
import { billingReady, paidPlan, billingMode, salesOpen, billingEnabled } from '../../_lib/billing-access.js';
import { operationsEnabled } from '../../_lib/billing-operations.js';
import { orgPreview } from '../../_lib/organisations.js';
import { signupEnabled } from '../../_lib/signup.js';

export async function onRequestGet({ request, env }) {
  const unavailable = requireDatabase(env);
  if (unavailable) return unavailable;
  try {
    const session = await getSession(request, env);
    const now = Math.floor(Date.now() / 1000);
    const owner = await env.DB.prepare('SELECT subject FROM site_owner WHERE singleton_id = 1 LIMIT 1').first();
    const ownerInvite = await env.DB.prepare(`
      SELECT s.token_hash FROM owner_invite_setup s JOIN account_invites i ON i.token_hash = s.token_hash
      WHERE i.consumed_at IS NULL AND i.expires_at > ?1 LIMIT 1
    `).bind(now).first();
    const ownerSetupAvailable = !owner && !ownerInvite
      && typeof env.OWNER_SETUP_TOKEN === 'string' && env.OWNER_SETUP_TOKEN.length >= 32;
    const canBill = billingReady(request, env);
    const signup = signupEnabled(request, env);
    const commerce = { ...(orgPreview(request, env) ? { organisationsEnabled: true } : {}), ...(signup ? { signupEnabled: true } : {}), ...(canBill ? { billing: { enabled: true, tier: 'free', status: 'none',mode:billingMode(request,env),checkoutAvailable:false } } : {}) };
    if (!session) return json({ authenticated: false, ownerSetupAvailable, ...commerce });
    if (canBill) {
      try { commerce.billing = { enabled: true, mode:billingMode(request,env),checkoutAvailable:salesOpen(request,env,session),operationsEnabled:operationsEnabled(request,env), ...(await paidPlan(env.DB, session.subject)) }; }
      catch { commerce.billing = { enabled: false, tier: 'free', status: 'unavailable' }; }
    }

    const grant = await env.DB.prepare(`
      SELECT expires_at, source
      FROM entitlements
      WHERE subject = ?1 AND scope = 'pilot_lab' AND status = 'active' AND expires_at > ?2
      ORDER BY expires_at DESC LIMIT 1
    `).bind(session.subject, now).first();

    const isOwner = await isOwnerSubject(env.DB, session.subject);
    const ownerResearch=isOwner&&['passkey','password'].includes(session.auth_method)&&billingEnabled(request,env);
    const accountKind = await env.DB.prepare(`
      SELECT CASE WHEN EXISTS (SELECT 1 FROM account_passwords WHERE subject = ?1) THEN 'password'
        WHEN account_kind = 'passkey' THEN 'passkey' ELSE 'legacy' END AS kind
      FROM accounts WHERE sub = ?1 LIMIT 1
    `).bind(session.subject).first();
    return json({
      authenticated: true,
      isOwner: isOwner && ['passkey', 'password'].includes(session.auth_method),
      ownerSetupAvailable,
      ...commerce,
      accountKind: accountKind?.kind || 'legacy',
      account: {
        subject: session.subject,
        email: session.email,
        name: session.display_name,
      },
      billingOperationsEnabled:ownerResearch&&operationsEnabled(request,env),
      pilotAccess: ownerResearch?{status:'active',source:'owner',expiresAt:null}:grant
        ? { status: 'active', source: grant.source, expiresAt: grant.expires_at }
        : { status: 'none', source: null, expiresAt: null },
    });
  } catch {
    return json({ error: 'identity_service_unavailable' }, 503);
  }
}
