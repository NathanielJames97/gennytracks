import {
  SESSION_COOKIE, clearCookieHeader, json, isSameOriginWrite, readCookie,
  requireDatabase, sha256Hex,
} from '../../_lib/access.js';

export async function onRequestPost({ request, env }) {
  const unavailable = requireDatabase(env);
  if (unavailable) return unavailable;
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);

  try {
    const token = readCookie(request, SESSION_COOKIE);
    if (token) {
      const tokenHash = await sha256Hex(token);
      const now = Math.floor(Date.now() / 1000);
      await env.DB.prepare('UPDATE sessions SET revoked_at = ?1 WHERE token_hash = ?2 AND revoked_at IS NULL')
        .bind(now, tokenHash).run();
    }
    return json({ authenticated: false }, 200, { 'Set-Cookie': clearCookieHeader(SESSION_COOKIE, request) });
  } catch {
    return json({ error: 'identity_service_unavailable' }, 503, { 'Set-Cookie': clearCookieHeader(SESSION_COOKIE, request) });
  }
}
