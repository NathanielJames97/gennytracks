import { json, requireDatabase, getSession, isOwnerSubject } from '../../_lib/access.js';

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
    if (!session) return json({ authenticated: false, ownerSetupAvailable });

    const grant = await env.DB.prepare(`
      SELECT expires_at, source
      FROM entitlements
      WHERE subject = ?1 AND scope = 'pilot_lab' AND status = 'active' AND expires_at > ?2
      ORDER BY expires_at DESC LIMIT 1
    `).bind(session.subject, now).first();

    const isOwner = await isOwnerSubject(env.DB, session.subject);
    const accountKind = await env.DB.prepare(`
      SELECT CASE WHEN EXISTS (SELECT 1 FROM account_passwords WHERE subject = ?1) THEN 'password'
        WHEN account_kind = 'passkey' THEN 'passkey' ELSE 'legacy' END AS kind
      FROM accounts WHERE sub = ?1 LIMIT 1
    `).bind(session.subject).first();
    return json({
      authenticated: true,
      isOwner: isOwner && ['passkey', 'password'].includes(session.auth_method),
      ownerSetupAvailable,
      accountKind: accountKind?.kind || 'legacy',
      account: {
        subject: session.subject,
        email: session.email,
        name: session.display_name,
      },
      pilotAccess: grant
        ? { status: 'active', source: grant.source, expiresAt: grant.expires_at }
        : { status: 'none', source: null, expiresAt: null },
    });
  } catch {
    return json({ error: 'identity_service_unavailable' }, 503);
  }
}
