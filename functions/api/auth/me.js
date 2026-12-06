import { json, requireDatabase, getSession } from '../../_lib/access.js';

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

    return json({
      authenticated: true,
      isOwner: typeof env.OWNER_GOOGLE_SUB === 'string'
        && env.OWNER_GOOGLE_SUB.length > 0
        && session.subject === env.OWNER_GOOGLE_SUB,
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
