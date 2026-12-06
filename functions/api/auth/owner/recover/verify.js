import { json, readJson, randomToken, sha256Hex, SESSION_SECONDS, isSameOriginWrite } from '../../../../_lib/access.js';
import { enforceAuthRateLimit } from '../../../../_lib/rate-limit.js';
import {
  appendSessionCookie, challengeFromRequest, clearStateCookie, consumeChallenge,
  createRecoveryCode, createSessionToken, verifyPasskeyRegistration,
  webAuthnConfig, webAuthnUnavailable,
} from '../../../../_lib/passkeys.js';

export async function onRequestPost({ request, env }, dependencies = {}) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const unavailable = webAuthnUnavailable(request, env);
  if (unavailable) return unavailable;
  const limited = await enforceAuthRateLimit(request, env, 'owner-recovery-verify', { limit: 5, windowSeconds: 900 });
  if (limited) return limited;
  const parsed = await readJson(request);
  if (parsed.error) return parsed.error;
  const credential = parsed.body.credential;
  if (!credential || typeof credential !== 'object' || typeof credential.id !== 'string'
      || credential.id.length < 1 || credential.id.length > 1024) return json({ error: 'owner_recovery_failed' }, 401);
  const config = webAuthnConfig(request, env);
  const challenge = await challengeFromRequest(request, env.DB, 'owner_recovery');
  if (!challenge) return json({ error: 'owner_recovery_failed' }, 401);
  try {
    const verify = dependencies.verifyRegistrationResponse;
    const verification = await verifyPasskeyRegistration({
      credential, challenge: challenge.challenge, config,
      ...(verify ? { verify } : {}),
    });
    if (!verification?.verified || !verification.registrationInfo?.credential || !verification.registrationInfo.userVerified) {
      return json({ error: 'owner_recovery_failed' }, 401);
    }
    const consumed = await consumeChallenge(env.DB, challenge.stateHash, 'owner_recovery');
    if (!consumed?.subject || !consumed.recovery_hash) return json({ error: 'owner_recovery_failed' }, 401);
    const registered = verification.registrationInfo;
    const savedCredential = registered.credential;
    if (savedCredential.id !== credential.id) return json({ error: 'owner_recovery_failed' }, 401);
    const id = randomToken(18);
    const now = Math.floor(Date.now() / 1000);
    const recoveryCode = createRecoveryCode();
    const recoveryHash = await sha256Hex(recoveryCode);
    const session = await createSessionToken();
    const results = await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO passkey_credentials
          (id, subject, credential_id, public_key, counter, transports_json, device_type, backed_up, created_at, last_used_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL
        WHERE EXISTS (SELECT 1 FROM owner_recovery_codes WHERE singleton_id = 1 AND subject = ?2 AND code_hash = ?10)
      `).bind(id, consumed.subject, savedCredential.id, savedCredential.publicKey, Number(savedCredential.counter) || 0,
        JSON.stringify(savedCredential.transports || []), registered.credentialDeviceType,
        registered.credentialBackedUp ? 1 : 0, now, consumed.recovery_hash),
      env.DB.prepare(`
        UPDATE owner_recovery_codes SET code_hash = ?1, created_at = ?2
        WHERE singleton_id = 1 AND subject = ?3 AND code_hash = ?4 AND changes() = 1
      `).bind(recoveryHash, now, consumed.subject, consumed.recovery_hash),
      env.DB.prepare(`
        DELETE FROM passkey_credentials
        WHERE subject = ?1 AND id <> ?2
          AND EXISTS (SELECT 1 FROM owner_recovery_codes WHERE singleton_id = 1 AND subject = ?1 AND code_hash = ?3)
      `).bind(consumed.subject, id, recoveryHash),
      env.DB.prepare(`
        UPDATE sessions SET revoked_at = ?1
        WHERE subject = ?2 AND revoked_at IS NULL
          AND EXISTS (SELECT 1 FROM owner_recovery_codes WHERE singleton_id = 1 AND subject = ?2 AND code_hash = ?3)
      `).bind(now, consumed.subject, recoveryHash),
      env.DB.prepare(`
        INSERT INTO sessions (token_hash, subject, created_at, expires_at, revoked_at, auth_method)
        SELECT ?1, ?2, ?3, ?4, NULL, 'passkey'
        WHERE EXISTS (SELECT 1 FROM owner_recovery_codes WHERE singleton_id = 1 AND subject = ?2 AND code_hash = ?5)
      `).bind(session.tokenHash, consumed.subject, now, now + SESSION_SECONDS, recoveryHash),
      env.DB.prepare(`
        INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
        SELECT ?1, 'owner_recovered', '{}', ?2 WHERE changes() = 1
      `).bind(consumed.subject, now),
    ]);
    if (!results?.[0]?.meta?.changes || !results?.[1]?.meta?.changes || !results?.[4]?.meta?.changes) {
      return json({ error: 'owner_recovery_failed' }, 401);
    }
    const response = json({ authenticated: true, recoveryCode });
    clearStateCookie(response, request);
    appendSessionCookie(response, request, session.token);
    return response;
  } catch {
    return json({ error: 'owner_recovery_failed' }, 401);
  }
}
