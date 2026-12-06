import { SESSION_SECONDS, cookieHeader, isSameOriginWrite, json, readJson, randomToken, sha256Hex } from '../../../_lib/access.js';
import { burnPasswordVerification, normalizeEmail, PASSWORD_MAX_LENGTH, verifyPassword } from '../../../_lib/passwords.js';
import { enforceAuthRateLimit } from '../../../_lib/rate-limit.js';

export async function onRequestPost({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const limited = await enforceAuthRateLimit(request, env, 'password-login-ip', { limit: 30, windowSeconds: 900 });
  if (limited) return limited;
  const parsed = await readJson(request, 4096);
  if (parsed.error) return parsed.error;
  const email = normalizeEmail(parsed.body.email);
  const password = typeof parsed.body.password === 'string' ? parsed.body.password : '';
  const emailLimit = await enforceAuthRateLimit(request, env, 'password-login-email', {
    limit: 8, windowSeconds: 900, discriminator: email || 'invalid-email',
  });
  if (emailLimit) return emailLimit;

  try {
    const credential = email ? await env.DB.prepare(`
      SELECT p.subject, p.salt, p.password_hash, p.iterations
      FROM account_passwords p JOIN accounts a ON a.sub = p.subject
      WHERE p.email = ?1 AND lower(a.email) = ?1 LIMIT 1
    `).bind(email).first() : null;
    const passwordWithinLimit = password.length <= PASSWORD_MAX_LENGTH;
    const verified = credential && passwordWithinLimit
      ? await verifyPassword(password, credential)
      : await burnPasswordVerification(password);
    if (!credential || !passwordWithinLimit || !verified) return json({ error: 'authentication_failed' }, 401);

    const now = Math.floor(Date.now() / 1000);
    const token = randomToken();
    const tokenHash = await sha256Hex(token);
    const results = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO sessions (token_hash, subject, created_at, expires_at, revoked_at, auth_method)
        VALUES (?1, ?2, ?3, ?4, NULL, 'password')
      `).bind(tokenHash, credential.subject, now, now + SESSION_SECONDS),
      env.DB.prepare(`
        INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
        VALUES (?1, 'password_login', '{}', ?2)
      `).bind(credential.subject, now),
      env.DB.prepare('UPDATE account_passwords SET updated_at = ?1 WHERE subject = ?2')
        .bind(now, credential.subject),
    ]);
    if (!results?.[0]?.meta?.changes) throw new Error('password_session_not_created');
    return json({ authenticated: true }, 200, {
      'Set-Cookie': cookieHeader('gt_session', token, SESSION_SECONDS, request),
    });
  } catch {
    return json({ error: 'authentication_failed' }, 401);
  }
}
