import { json, requireDatabase, getSession, isOwnerSubject } from '../../_lib/access.js';

export async function onRequestGet({ request, env }) {
  const unavailable = requireDatabase(env);
  if (unavailable) return unavailable;
  try {
    const session = await getSession(request, env);
    if (!session) return json({ authenticated: false });
    const now = Math.floor(Date.now() / 1000);
    const grant = await env.DB.prepare(`
      SELECT expires_at, source
      FROM entitlements
      WHERE subject = ?1 AND scope = 'pilot_lab' AND status = 'active' AND expires_at > ?2
      ORDER BY expires_at DESC LIMIT 1
    `).bind(session.subject, now).first();

    const isOwner = await isOwnerSubject(env.DB, session.subject);
    const owner = await env.DB.prepare('SELECT subject FROM site_owner WHERE singleton_id = 1 LIMIT 1').first();
    return json({
      authenticated: true,
      isOwner: isOwner && session.auth_method === 'passkey',
      ownerSetupAvailable: !owner && session.auth_method === 'passkey'
        && typeof env.OWNER_SETUP_TOKEN === 'string' && env.OWNER_SETUP_TOKEN.length >= 32,
      accountKind: (await env.DB.prepare('SELECT account_kind FROM accounts WHERE sub = ?1 LIMIT 1').bind(session.subject).first())?.account_kind || 'legacy',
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
