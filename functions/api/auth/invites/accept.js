import { SESSION_SECONDS, cookieHeader, isSameOriginWrite, json, readJson, randomToken, sha256Hex } from '../../../_lib/access.js';
import { cleanDisplayName } from '../../../_lib/passkeys.js';
import { createPasswordRecord, normalizeEmail, validNewPassword } from '../../../_lib/passwords.js';
import { enforceAuthRateLimit } from '../../../_lib/rate-limit.js';

export async function onRequestPost({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const limited = await enforceAuthRateLimit(request, env, 'invite-accept', { limit: 10, windowSeconds: 3600 });
  if (limited) return limited;
  const parsed = await readJson(request, 8192);
  if (parsed.error) return parsed.error;
  const inviteCode = typeof parsed.body.inviteCode === 'string' ? parsed.body.inviteCode : '';
  const email = normalizeEmail(parsed.body.email);
  const displayName = cleanDisplayName(parsed.body.displayName);
  const password = typeof parsed.body.password === 'string' ? parsed.body.password : '';
  if (inviteCode.length < 32 || inviteCode.length > 128 || !email || !displayName || !validNewPassword(password)) {
    return json({ error: 'invite_invalid', message: 'Check the invite details and password requirements.' }, 400);
  }

  try {
    const now = Math.floor(Date.now() / 1000);
    const tokenHash = await sha256Hex(inviteCode);
    const invite = await env.DB.prepare(`
      SELECT email, role FROM account_invites
      WHERE token_hash = ?1 AND email = ?2 AND consumed_at IS NULL AND expires_at > ?3 LIMIT 1
    `).bind(tokenHash, email, now).first();
    if (!invite) return json({ error: 'invite_invalid', message: 'This invitation is invalid or has expired.' }, 400);
    const passwordRecord = await createPasswordRecord(password);
    const subject = randomToken(24);
    const sessionToken = randomToken();
    const sessionHash = await sha256Hex(sessionToken);
    const statements = [
      env.DB.prepare(`
        INSERT INTO accounts (sub, email, display_name, picture_url, created_at, updated_at, account_kind)
        SELECT ?1, ?2, ?3, NULL, ?4, ?4, 'legacy'
        WHERE EXISTS (
          SELECT 1 FROM account_invites i WHERE i.token_hash = ?5 AND i.email = ?2
            AND i.role = ?6 AND i.consumed_at IS NULL AND i.expires_at > ?4
            AND (i.role = 'member' OR EXISTS (SELECT 1 FROM owner_invite_setup s WHERE s.token_hash = i.token_hash))
        ) AND NOT EXISTS (SELECT 1 FROM site_owner WHERE singleton_id = 1 AND ?6 = 'owner')
          AND NOT EXISTS (SELECT 1 FROM accounts WHERE lower(email) = ?2)
      `).bind(subject, email, displayName, now, tokenHash, invite.role),
      env.DB.prepare(`
        INSERT INTO account_passwords (subject, email, salt, password_hash, iterations, created_at, updated_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?6 WHERE EXISTS (SELECT 1 FROM accounts WHERE sub = ?1)
      `).bind(subject, email, passwordRecord.salt, passwordRecord.passwordHash, passwordRecord.iterations, now),
    ];
    if (invite.role === 'owner') {
      statements.push(env.DB.prepare(`
        INSERT INTO site_owner (singleton_id, subject, established_at)
        SELECT 1, ?1, ?2 WHERE EXISTS (SELECT 1 FROM accounts WHERE sub = ?1)
          AND EXISTS (SELECT 1 FROM owner_invite_setup WHERE singleton_id = 1 AND token_hash = ?3)
          AND NOT EXISTS (SELECT 1 FROM site_owner WHERE singleton_id = 1)
      `).bind(subject, now, tokenHash));
    }
    statements.push(env.DB.prepare(`
      UPDATE account_invites SET consumed_at = ?1, consumed_by = ?2
      WHERE token_hash = ?3 AND email = ?4 AND role = ?5 AND consumed_at IS NULL AND expires_at > ?1
        AND EXISTS (SELECT 1 FROM account_passwords WHERE subject = ?2)
        AND (?5 = 'member' OR EXISTS (SELECT 1 FROM site_owner WHERE singleton_id = 1 AND subject = ?2))
    `).bind(now, subject, tokenHash, email, invite.role));
    statements.push(env.DB.prepare(`
      INSERT INTO sessions (token_hash, subject, created_at, expires_at, revoked_at, auth_method)
      SELECT ?1, ?2, ?3, ?4, NULL, 'password'
      WHERE EXISTS (SELECT 1 FROM account_invites WHERE token_hash = ?5 AND consumed_by = ?2)
    `).bind(sessionHash, subject, now, now + SESSION_SECONDS, tokenHash));
    statements.push(env.DB.prepare(`
      INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
      SELECT ?1, 'account_created', '{"method":"invite_password"}', ?2
      WHERE EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?3 AND subject = ?1)
    `).bind(subject, now, sessionHash));
    if (invite.role === 'owner') {
      statements.push(env.DB.prepare(`
        INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
        SELECT ?1, 'owner_claimed', '{"method":"owner_invite"}', ?2
        WHERE EXISTS (SELECT 1 FROM site_owner WHERE singleton_id = 1 AND subject = ?1)
      `).bind(subject, now));
    }

    const results = await env.DB.batch(statements);
    const ownerInserted = invite.role === 'owner' ? results[2]?.meta?.changes : 1;
    const consumedIndex = invite.role === 'owner' ? 3 : 2;
    const sessionIndex = invite.role === 'owner' ? 4 : 3;
    if (!results[0]?.meta?.changes || !results[1]?.meta?.changes || !ownerInserted
        || !results[consumedIndex]?.meta?.changes || !results[sessionIndex]?.meta?.changes) {
      return json({ error: 'invite_invalid', message: 'This invitation is invalid or has already been used.' }, 400);
    }
    return json({ authenticated: true, account: { email, name: displayName, subject } }, 201, {
      'Set-Cookie': cookieHeader('gt_session', sessionToken, SESSION_SECONDS, request),
    });
  } catch {
    return json({ error: 'invite_invalid', message: 'This invitation is invalid, expired, or already used.' }, 400);
  }
}
