import { json, readJson, sha256Hex, isSameOriginWrite } from '../../../../_lib/access.js';
import { enforceAuthRateLimit } from '../../../../_lib/rate-limit.js';
import {
  appendStateCookie, cleanDisplayName, makePasskeyRegistrationOptions,
  saveChallenge, sanitizeTransports, webAuthnConfig, webAuthnUnavailable,
} from '../../../../_lib/passkeys.js';

export async function onRequestPost({ request, env }, dependencies = {}) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const limited = await enforceAuthRateLimit(request, env, 'owner-recovery-options', { limit: 5, windowSeconds: 900 });
  if (limited) return limited;
  const unavailable = webAuthnUnavailable(request, env);
  if (unavailable) return unavailable;
  const parsed = await readJson(request, 4096);
  if (parsed.error) return parsed.error;
  const recoveryCode = typeof parsed.body.recoveryCode === 'string' ? parsed.body.recoveryCode.trim() : '';
  if (recoveryCode.length < 20 || recoveryCode.length > 100) return json({ error: 'owner_recovery_failed' }, 401);
  try {
    const codeHash = await sha256Hex(recoveryCode);
    const owner = await env.DB.prepare(`
      SELECT r.subject, a.display_name FROM owner_recovery_codes r
      JOIN site_owner o ON o.subject = r.subject JOIN accounts a ON a.sub = r.subject
      WHERE r.singleton_id = 1 AND r.code_hash = ?1 LIMIT 1
    `).bind(codeHash).first();
    if (!owner) return json({ error: 'owner_recovery_failed' }, 401);
    const rows = await env.DB.prepare('SELECT credential_id, transports_json FROM passkey_credentials WHERE subject = ?1')
      .bind(owner.subject).all();
    const excludeCredentials = (rows.results || []).map((row) => {
      let transports = [];
      try { transports = sanitizeTransports(JSON.parse(row.transports_json || '[]')); } catch { /* ignore malformed metadata */ }
      return { id: row.credential_id, transports };
    });
    const config = webAuthnConfig(request, env);
    const displayName = cleanDisplayName(owner.display_name) || 'GennyTracks owner';
    const options = await makePasskeyRegistrationOptions({
      rpID: config.rpID, subject: owner.subject, displayName, excludeCredentials,
      ...(dependencies.generateRegistrationOptions ? { generate: dependencies.generateRegistrationOptions } : {}),
    });
    const state = await saveChallenge(env.DB, {
      challenge: options.challenge, purpose: 'owner_recovery', subject: owner.subject,
      displayName, recoveryHash: codeHash,
    });
    return appendStateCookie(json(options), request, state.stateToken);
  } catch {
    return json({ error: 'owner_recovery_failed' }, 401);
  }
}
