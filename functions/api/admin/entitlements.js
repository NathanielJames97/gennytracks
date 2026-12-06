import {
  isSameOriginWrite, json, readJson, requireOwner,
} from '../../_lib/access.js';

function cleanReason(value) {
  return typeof value === 'string' ? value.trim().slice(0, 500) : '';
}

export async function onRequestPost({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requireOwner(request, env);
  if (auth.response) return auth.response;

  const parsed = await readJson(request);
  if (parsed.error) return parsed.error;
  const { action, subject } = parsed.body;
  const reason = cleanReason(parsed.body.reason);
  if (!['grant', 'revoke'].includes(action) || typeof subject !== 'string'
      || subject.length < 1 || subject.length > 255) {
    return json({ error: 'invalid_request' }, 400);
  }

  try {
    const account = await env.DB.prepare('SELECT sub FROM accounts WHERE sub = ?1 LIMIT 1')
      .bind(subject).first();
    if (!account) return json({ error: 'account_not_found' }, 404);

    const now = Math.floor(Date.now() / 1000);
    if (action === 'grant') {
      const expiresMs = typeof parsed.body.expiresAt === 'string' ? Date.parse(parsed.body.expiresAt) : NaN;
      if (!Number.isFinite(expiresMs)) return json({ error: 'valid_expiry_required' }, 400);
      const expiresAt = Math.floor(expiresMs / 1000);
      if (expiresAt <= now + 60 || expiresAt > now + 365 * 24 * 60 * 60) {
        return json({ error: 'expiry_out_of_range' }, 400);
      }
      const details = JSON.stringify({ scope: 'pilot_lab', source: 'manual', expiresAt, reason });
      await env.DB.batch([
        env.DB.prepare(`
          INSERT INTO entitlements
            (subject, scope, source, status, granted_by, granted_at, expires_at, reason)
          VALUES (?1, 'pilot_lab', 'manual', 'active', ?2, ?3, ?4, ?5)
        `).bind(subject, auth.session.subject, now, expiresAt, reason),
        env.DB.prepare(`
          INSERT INTO audit_log (actor_sub, action, target_sub, detail_json, created_at)
          VALUES (?1, 'manual_grant', ?2, ?3, ?4)
        `).bind(auth.session.subject, subject, details, now),
      ]);
      return json({ ok: true, accessStatus: 'active', source: 'manual', expiresAt });
    }

    const active = await env.DB.prepare(`
      SELECT id FROM entitlements
      WHERE subject = ?1 AND scope = 'pilot_lab' AND status = 'active' AND expires_at > ?2
      LIMIT 1
    `).bind(subject, now).first();
    if (!active) return json({ error: 'no_active_grant' }, 409);
    const details = JSON.stringify({ scope: 'pilot_lab', reason });
    const results = await env.DB.batch([
      env.DB.prepare(`
        UPDATE entitlements
        SET status = 'revoked', revoked_by = ?1, revoked_at = ?2
        WHERE subject = ?3 AND scope = 'pilot_lab' AND status = 'active' AND expires_at > ?2
      `).bind(auth.session.subject, now, subject),
      env.DB.prepare(`
        INSERT INTO audit_log (actor_sub, action, target_sub, detail_json, created_at)
        SELECT ?1, 'manual_revoke', ?2, ?3, ?4 WHERE changes() > 0
      `).bind(auth.session.subject, subject, details, now),
    ]);
    if (!results?.[0]?.meta?.changes) return json({ error: 'no_active_grant' }, 409);    return json({ ok: true, accessStatus: 'none' });
  } catch {
    return json({ error: 'admin_service_unavailable' }, 503);
  }
}
