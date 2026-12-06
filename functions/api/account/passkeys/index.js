import { json, requireSession } from '../../../_lib/access.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  try {
    const result = await env.DB.prepare(`
      SELECT id, device_type AS deviceType, backed_up AS backedUp, created_at AS createdAt, last_used_at AS lastUsedAt
      FROM passkey_credentials WHERE subject = ?1 ORDER BY created_at ASC
    `).bind(auth.session.subject).all();
    return json({ passkeys: (result.results || []).map((row) => ({ ...row, backedUp: Boolean(row.backedUp) })) });
  } catch {
    return json({ error: 'passkey_service_unavailable' }, 503);
  }
}
