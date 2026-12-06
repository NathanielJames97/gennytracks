import { randomToken, SESSION_SECONDS } from '../../../_lib/access.js';
import {
  appendSessionCookie, challengeFromRequest, clearStateCookie, consumeChallenge,
  createSessionToken, requireExistingPasskeySession, sameOriginFailure, sanitizeTransports, toUint8Array,
  verifyPasskeyRegistration, webAuthnConfig, webAuthnUnavailable,
} from '../../../_lib/passkeys.js';
import { json, readJson, readCookie } from '../../../_lib/access.js';
import { WEBAUTHN_STATE_COOKIE } from '../../../_lib/passkeys.js';

function credentialId(value) {
  return typeof value === 'string' && value.length >= 1 && value.length <= 1024 ? value : '';
}

function transports(value) {
  return JSON.stringify(Array.isArray(value) ? value : []);
}

export async function onRequestPost({ request, env }, dependencies = {}) {
  const sameOrigin = sameOriginFailure(request);
  if (sameOrigin) return sameOrigin;
  const unavailable = webAuthnUnavailable(request, env);
  if (unavailable) return unavailable;
  const parsed = await readJson(request);
  if (parsed.error) return parsed.error;
  const credential = parsed.body.credential;
  if (!credential || typeof credential !== 'object' || !credentialId(credential.id)) {
    return json({ error: 'invalid_passkey_response' }, 400);
  }
  const config = webAuthnConfig(request, env);

  try {
    const challenge = await challengeFromRequest(request, env.DB, 'registration');
    const addPasskeyChallenge = challenge || await challengeFromRequest(request, env.DB, 'add_passkey');
    if (!addPasskeyChallenge) return json({ error: 'passkey_challenge_expired' }, 409);
    const activeChallenge = addPasskeyChallenge;
    const adding = activeChallenge.purpose === 'add_passkey';
    const auth = await requireExistingPasskeySession(request, env);
    if (auth.response) return auth.response;
    if (adding && auth.session?.subject !== activeChallenge.subject) {
      return json({ error: 'authentication_required' }, 401);
    }
    if (!adding && auth.session) return json({ error: 'account_already_signed_in' }, 409);

    const verify = dependencies.verifyRegistrationResponse;
    const verification = await verifyPasskeyRegistration({
      credential, challenge: activeChallenge.challenge, config,
      ...(verify ? { verify } : {}),
    });
    if (!verification?.verified || !verification.registrationInfo?.credential || !verification.registrationInfo.userVerified) {
      return json({ error: 'passkey_verification_failed' }, 400);
    }

    const consumed = await consumeChallenge(env.DB, activeChallenge.stateHash, activeChallenge.purpose);
    if (!consumed || consumed.subject !== activeChallenge.subject) return json({ error: 'passkey_challenge_expired' }, 409);
    const registered = verification.registrationInfo;
    const savedCredential = registered.credential;
    if (savedCredential.id !== credential.id) return json({ error: 'passkey_verification_failed' }, 400);
    const id = randomToken(18);
    const now = Math.floor(Date.now() / 1000);
    const auditAction = adding ? 'passkey_added' : 'account_created';
    const token = adding ? null : await createSessionToken();
    const statements = [];
    if (!adding) {
      statements.push(env.DB.prepare(`
        INSERT INTO accounts (sub, email, display_name, picture_url, created_at, updated_at, account_kind)
        VALUES (?1, '', ?2, NULL, ?3, ?3, 'passkey')
      `).bind(activeChallenge.subject, activeChallenge.display_name, now));
    }
    statements.push(env.DB.prepare(`
      INSERT INTO passkey_credentials
        (id, subject, credential_id, public_key, counter, transports_json, device_type, backed_up, created_at, last_used_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL)
    `).bind(
      id, activeChallenge.subject, savedCredential.id, toUint8Array(savedCredential.publicKey),
      Number(savedCredential.counter) || 0, transports(sanitizeTransports(savedCredential.transports)),
      registered.credentialDeviceType, registered.credentialBackedUp ? 1 : 0, now,
    ));
    if (token) {
      statements.push(env.DB.prepare(`
        INSERT INTO sessions (token_hash, subject, created_at, expires_at, revoked_at, auth_method)
        VALUES (?1, ?2, ?3, ?4, NULL, 'passkey')
      `).bind(token.tokenHash, activeChallenge.subject, now, now + SESSION_SECONDS));
    }
    statements.push(env.DB.prepare(`
      INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
      VALUES (?1, ?2, '{}', ?3)
    `).bind(activeChallenge.subject, auditAction, now));
    await env.DB.batch(statements);

    const response = json({
      authenticated: !adding,
      passkeyAdded: true,
      account: { subject: activeChallenge.subject, name: activeChallenge.display_name, email: '' },
    }, adding ? 200 : 201);
    clearStateCookie(response, request);
    if (token) appendSessionCookie(response, request, token.token);
    return response;
  } catch {
    const response = json({ error: 'passkey_service_unavailable' }, 503);
    const state = readCookie(request, WEBAUTHN_STATE_COOKIE);
    if (!state) return response;
    return clearStateCookie(response, request);
  }
}
