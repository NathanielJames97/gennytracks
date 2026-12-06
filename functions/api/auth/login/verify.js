import {
  appendSessionCookie, challengeFromRequest, clearStateCookie,
  consumeChallenge, createSessionToken, sameOriginFailure,
  verifyPasskeyAuthentication, webAuthnConfig, webAuthnUnavailable,
} from '../../../_lib/passkeys.js';
import { json, readJson, SESSION_SECONDS } from '../../../_lib/access.js';
import { enforceAuthRateLimit } from '../../../_lib/rate-limit.js';

export async function onRequestPost({ request, env }, dependencies = {}) {
  const sameOrigin = sameOriginFailure(request);
  if (sameOrigin) return sameOrigin;
  const unavailable = webAuthnUnavailable(request, env);
  if (unavailable) return unavailable;
  const limited = await enforceAuthRateLimit(request, env, 'passkey-login-verify', { limit: 10, windowSeconds: 900 });
  if (limited) return limited;
  const parsed = await readJson(request);
  if (parsed.error) return parsed.error;
  const credential = parsed.body.credential;
  if (!credential || typeof credential !== 'object' || typeof credential.id !== 'string'
      || credential.id.length < 1 || credential.id.length > 1024) {
    return json({ error: 'authentication_failed' }, 401);
  }
  const config = webAuthnConfig(request, env);
  const challenge = await challengeFromRequest(request, env.DB, 'login');
  if (!challenge) return json({ error: 'authentication_failed' }, 401);

  try {
    const passkey = await env.DB.prepare(`
      SELECT id, subject, credential_id, public_key, counter, transports_json
      FROM passkey_credentials WHERE credential_id = ?1 LIMIT 1
    `).bind(credential.id).first();
    if (!passkey) return json({ error: 'authentication_failed' }, 401);

    const verify = dependencies.verifyAuthenticationResponse;
    const verification = await verifyPasskeyAuthentication({
      credential, record: passkey, challenge: challenge.challenge, config,
      ...(verify ? { verify } : {}),
    });
    if (!verification?.verified || !verification.authenticationInfo) return json({ error: 'authentication_failed' }, 401);

    const consumed = await consumeChallenge(env.DB, challenge.stateHash, 'login');
    if (!consumed) return json({ error: 'authentication_failed' }, 401);
    const now = Math.floor(Date.now() / 1000);
    const session = await createSessionToken();
    const authInfo = verification.authenticationInfo;
    if (authInfo.userVerified !== true || authInfo.credentialID !== passkey.credential_id) {
      return json({ error: 'authentication_failed' }, 401);
    }
    const results = await env.DB.batch([
      env.DB.prepare(`
        UPDATE passkey_credentials
        SET counter = ?1, device_type = ?2, backed_up = ?3, last_used_at = ?4
        WHERE id = ?5 AND credential_id = ?6 AND subject = ?7 AND counter = ?8
      `).bind(
        Number(authInfo.newCounter) || 0,
        authInfo.credentialDeviceType,
        authInfo.credentialBackedUp ? 1 : 0,
        now,
        passkey.id,
        passkey.credential_id,
        passkey.subject,
        Number(passkey.counter) || 0,
      ),
      env.DB.prepare(`
        INSERT INTO sessions (token_hash, subject, created_at, expires_at, revoked_at, auth_method)
        SELECT ?1, ?2, ?3, ?4, NULL, 'passkey' WHERE changes() = 1
      `).bind(session.tokenHash, passkey.subject, now, now + SESSION_SECONDS),
      env.DB.prepare(`
        INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
        SELECT ?1, 'passkey_login', '{}', ?2 WHERE changes() = 1
      `).bind(passkey.subject, now),
    ]);
    if (!results?.[0]?.meta?.changes || !results?.[1]?.meta?.changes) {
      return json({ error: 'authentication_failed' }, 401);
    }
    const response = json({ authenticated: true });
    clearStateCookie(response, request);
    appendSessionCookie(response, request, session.token);
    return response;
  } catch {
    return json({ error: 'authentication_failed' }, 401);
  }
}
