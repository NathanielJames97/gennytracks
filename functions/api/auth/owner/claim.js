import { json, readJson, requireSession, isSameOriginWrite, sha256Hex } from '../../../_lib/access.js';
import { createRecoveryCode, ownerSetupTokenMatches } from '../../../_lib/passkeys.js';
import { enforceAuthRateLimit } from '../../../_lib/rate-limit.js';

export async function onRequestPost({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requireSession(request, env);
  if (auth.response) return auth.response;
  if (auth.session.auth_method !== 'passkey') return json({ error: 'passkey_authentication_required' }, 403);
  const parsed = await readJson(request);
  if (parsed.error) return parsed.error;
  if (typeof env.OWNER_SETUP_TOKEN !== 'string' || env.OWNER_SETUP_TOKEN.length < 32) {
    return json({ error: 'owner_setup_unavailable' }, 503);
  }
  try {
    const now = Math.floor(Date.now() / 1000);
    const issuedInvite = await env.DB.prepare(`
      SELECT s.token_hash FROM owner_invite_setup s
      JOIN account_invites i ON i.token_hash = s.token_hash
      WHERE i.consumed_at IS NULL AND i.expires_at > ?1 LIMIT 1
    `).bind(now).first();
    if (issuedInvite) return json({ error: 'owner_invite_flow_required' }, 409);
    const limited = await enforceAuthRateLimit(request, env, 'owner-claim', {
      limit: 5, windowSeconds: 900, discriminator: auth.session.subject,
    });
    if (limited) return limited;
    const passkey = await env.DB.prepare('SELECT id FROM passkey_credentials WHERE subject = ?1 LIMIT 1')
      .bind(auth.session.subject).first();
    if (!passkey) return json({ error: 'passkey_required' }, 403);
    const owner = await env.DB.prepare('SELECT subject FROM site_owner WHERE singleton_id = 1 LIMIT 1').first();
    if (owner) return json({ error: 'owner_already_claimed' }, 409);
    if (!await ownerSetupTokenMatches(parsed.body.setupToken, env.OWNER_SETUP_TOKEN)) {
      return json({ error: 'setup_token_invalid' }, 403);
    }
    const recoveryCode = createRecoveryCode();
    const recoveryHash = await sha256Hex(recoveryCode);
    const results = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO site_owner (singleton_id, subject, established_at)
        SELECT 1, ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM site_owner WHERE singleton_id = 1)
      `).bind(auth.session.subject, now),
      env.DB.prepare(`
        INSERT INTO owner_recovery_codes (singleton_id, subject, code_hash, created_at)
        SELECT 1, ?1, ?2, ?3 WHERE changes() = 1
      `).bind(auth.session.subject, recoveryHash, now),
      env.DB.prepare(`
        INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
        SELECT ?1, 'owner_claimed', '{}', ?2 WHERE changes() = 1
      `).bind(auth.session.subject, now),
    ]);
    if (!results?.[0]?.meta?.changes) return json({ error: 'owner_already_claimed' }, 409);
    if (!results?.[1]?.meta?.changes || !results?.[2]?.meta?.changes) return json({ error: 'owner_setup_unavailable' }, 503);
    return json({ ok: true, recoveryCode }, 201);
  } catch {
    return json({ error: 'owner_setup_unavailable' }, 503);
  }
}
