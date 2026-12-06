import { isSameOriginWrite, json, readJson, randomToken, sha256Hex } from '../../../_lib/access.js';
import { ownerSetupTokenMatches } from '../../../_lib/passkeys.js';
import { normalizeEmail } from '../../../_lib/passwords.js';
import { enforceAuthRateLimit } from '../../../_lib/rate-limit.js';

export async function onRequestPost({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const limited = await enforceAuthRateLimit(request, env, 'owner-invite-setup', { limit: 3, windowSeconds: 86400 });
  if (limited) return limited;
  const parsed = await readJson(request, 4096);
  if (parsed.error) return parsed.error;
  const email = normalizeEmail(parsed.body.email);
  if (!email) return json({ error: 'valid_email_required' }, 400);
  if (typeof env.OWNER_SETUP_TOKEN !== 'string' || env.OWNER_SETUP_TOKEN.length < 32) {
    return json({ error: 'owner_setup_unavailable' }, 503);
  }

  try {
    if (!await ownerSetupTokenMatches(parsed.body.setupToken, env.OWNER_SETUP_TOKEN)) {
      return json({ error: 'owner_setup_failed' }, 403);
    }
    const now = Math.floor(Date.now() / 1000);
    const owner = await env.DB.prepare('SELECT subject FROM site_owner WHERE singleton_id = 1 LIMIT 1').first();
    if (owner) return json({ error: 'owner_already_configured' }, 409);
    const existingAccount = await env.DB.prepare('SELECT sub FROM accounts WHERE lower(email) = ?1 LIMIT 1').bind(email).first();
    if (existingAccount) return json({ error: 'owner_invitee_account_exists' }, 409);

    // Let the operator replace only an unused invitation that has expired.
    await env.DB.prepare(`
      DELETE FROM owner_invite_setup
      WHERE singleton_id = 1 AND token_hash IN (
        SELECT token_hash FROM account_invites
        WHERE role = 'owner' AND consumed_at IS NULL AND expires_at <= ?1
      )
    `).bind(now).run();
    const existing = await env.DB.prepare('SELECT token_hash FROM owner_invite_setup WHERE singleton_id = 1 LIMIT 1').first();
    if (existing) return json({ error: 'owner_invite_already_issued' }, 409);

    const inviteCode = randomToken(32);
    const tokenHash = await sha256Hex(inviteCode);
    const expiresAt = now + 24 * 60 * 60;
    const results = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO account_invites (token_hash, email, role, created_by, created_at, expires_at)
        VALUES (?1, ?2, 'owner', NULL, ?3, ?4)
      `).bind(tokenHash, email, now, expiresAt),
      env.DB.prepare(`
        INSERT INTO owner_invite_setup (singleton_id, token_hash, created_at)
        VALUES (1, ?1, ?2)
      `).bind(tokenHash, now),
      env.DB.prepare(`
        INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
        VALUES (NULL, 'owner_invite_created', '{"role":"owner"}', ?1)
      `).bind(now),
    ]);
    if (results.some((result) => !result?.meta?.changes)) throw new Error('owner_invite_not_created');
    return json({ inviteCode, email, expiresAt }, 201);
  } catch {
    return json({ error: 'owner_invite_unavailable' }, 503);
  }
}
