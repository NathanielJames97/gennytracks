import { isSameOriginWrite, json, randomToken, sha256Hex, readJson, requireOwner } from '../../_lib/access.js';
import { normalizeEmail } from '../../_lib/passwords.js';
import { enforceAuthRateLimit } from '../../_lib/rate-limit.js';

export async function onRequestPost({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requireOwner(request, env);
  if (auth.response) return auth.response;
  const limited = await enforceAuthRateLimit(request, env, 'admin-invite-create', {
    limit: 5, windowSeconds: 86400, discriminator: auth.session.subject,
  });
  if (limited) return limited;
  const parsed = await readJson(request, 4096);
  if (parsed.error) return parsed.error;
  const email = normalizeEmail(parsed.body.email);
  if (!email) return json({ error: 'valid_email_required' }, 400);

  try {
    const existingAccount = await env.DB.prepare('SELECT sub FROM accounts WHERE lower(email) = ?1 LIMIT 1').bind(email).first();
    if (existingAccount) return json({ error: 'account_already_exists' }, 409);
    const now = Math.floor(Date.now() / 1000);
    const activeInvite = await env.DB.prepare(`
      SELECT token_hash FROM account_invites
      WHERE email = ?1 AND role = 'member' AND consumed_at IS NULL AND expires_at > ?2 LIMIT 1
    `).bind(email, now).first();
    if (activeInvite) return json({ error: 'invite_already_active' }, 409);

    const inviteCode = randomToken(32);
    const tokenHash = await sha256Hex(inviteCode);
    const expiresAt = now + 7 * 24 * 60 * 60;
    const results = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO account_invites (token_hash, email, role, created_by, created_at, expires_at)
        VALUES (?1, ?2, 'member', ?3, ?4, ?5)
      `).bind(tokenHash, email, auth.session.subject, now, expiresAt),
      env.DB.prepare(`
        INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
        VALUES (?1, 'account_invited', '{"role":"member"}', ?2)
      `).bind(auth.session.subject, now),
    ]);
    if (results.some((result) => !result?.meta?.changes)) throw new Error('invite_not_created');
    return json({ inviteCode, email, expiresAt }, 201);
  } catch {
    return json({ error: 'invite_service_unavailable' }, 503);
  }
}
