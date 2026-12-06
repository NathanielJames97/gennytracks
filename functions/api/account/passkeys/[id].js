import { json, requireSession, isSameOriginWrite } from '../../../_lib/access.js';

export async function onRequestDelete({ request, env, params }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  const id = typeof params?.id === 'string' ? params.id.slice(0, 100) : '';
  if (!id) return json({ error: 'passkey_not_found' }, 404);
  try {
    const now = Math.floor(Date.now() / 1000);
    const results = await env.DB.batch([
      env.DB.prepare(`
        DELETE FROM passkey_credentials WHERE id = ?1 AND subject = ?2
          AND (SELECT COUNT(*) FROM passkey_credentials WHERE subject = ?2) > 1
      `).bind(id, auth.session.subject),
      env.DB.prepare(`
        INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
        SELECT ?1, 'passkey_removed', ?2, ?3 WHERE changes() = 1
      `).bind(auth.session.subject, JSON.stringify({ passkeyId: id }), now),
    ]);
    if (results?.[0]?.meta?.changes) return json({ ok: true });
    const existing = await env.DB.prepare('SELECT id FROM passkey_credentials WHERE id = ?1 AND subject = ?2 LIMIT 1')
      .bind(id, auth.session.subject).first();
    return existing ? json({ error: 'last_passkey_cannot_be_removed' }, 409) : json({ error: 'passkey_not_found' }, 404);
  } catch {
    return json({ error: 'passkey_service_unavailable' }, 503);
  }
}
