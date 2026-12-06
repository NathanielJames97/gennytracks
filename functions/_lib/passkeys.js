import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import {
  SESSION_COOKIE, SESSION_SECONDS, clearCookieHeader, cookieHeader,
  isSameOriginWrite, json, randomToken, readCookie, requireDatabase,
  requireSession, sha256Hex,
} from './access.js';

export const WEBAUTHN_STATE_COOKIE = 'gt_webauthn_state';
export const WEBAUTHN_CHALLENGE_SECONDS = 5 * 60;
export const PASSKEY_ALGORITHMS = [-7, -257];
const SAFE_TRANSPORTS = new Set(['ble', 'hybrid', 'internal', 'nfc', 'usb']);

export function webAuthnConfig(request, env) {
  const rpID = typeof env?.WEBAUTHN_RP_ID === 'string' ? env.WEBAUTHN_RP_ID.trim().toLowerCase() : '';
  const origin = typeof env?.WEBAUTHN_ORIGIN === 'string' ? env.WEBAUTHN_ORIGIN.trim() : '';
  if (!rpID || !origin || !/^[a-z0-9.-]+$/.test(rpID) || rpID.startsWith('.') || rpID.endsWith('.')) return null;
  try {
    const configuredOrigin = new URL(origin);
    const requestUrl = new URL(request.url);
    if (configuredOrigin.origin !== origin || configuredOrigin.pathname !== '/' || configuredOrigin.search || configuredOrigin.hash) return null;
    if (requestUrl.origin !== configuredOrigin.origin) return null;
    const local = rpID === 'localhost' && ['localhost', '127.0.0.1'].includes(configuredOrigin.hostname);
    if (configuredOrigin.protocol !== 'https:' && !(local && configuredOrigin.protocol === 'http:')) return null;
    const hostname = configuredOrigin.hostname.toLowerCase();
    if (hostname !== rpID && !hostname.endsWith('.' + rpID)) return null;
    return { rpID, origin: configuredOrigin.origin };
  } catch {
    return null;
  }
}

export function webAuthnUnavailable(request, env) {
  const unavailable = requireDatabase(env);
  if (unavailable) return unavailable;
  return webAuthnConfig(request, env)
    ? null
    : json({ error: 'passkey_service_not_configured', message: 'Passkey sign-in is not configured for this host.' }, 503);
}

export function sameOriginFailure(request) {
  return isSameOriginWrite(request) ? null : json({ error: 'same_origin_required' }, 403);
}

export function cleanDisplayName(value) {
  if (typeof value !== 'string') return '';
  const name = value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80);
  return name.length >= 2 ? name : '';
}

export function sanitizeTransports(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((transport) => typeof transport === 'string' && SAFE_TRANSPORTS.has(transport)))].slice(0, 5);
}

export function toUint8Array(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new Error('invalid_public_key');
}

export async function saveChallenge(db, { challenge, purpose, subject = null, displayName = '', recoveryHash = null }, now = Math.floor(Date.now() / 1000)) {
  const stateToken = randomToken();
  const stateHash = await sha256Hex(stateToken);
  const expiresAt = now + WEBAUTHN_CHALLENGE_SECONDS;
  await db.prepare('DELETE FROM webauthn_challenges WHERE expires_at <= ?1').bind(now).run();
  await db.prepare(`
    INSERT INTO webauthn_challenges
      (state_hash, challenge, purpose, subject, display_name, recovery_hash, created_at, expires_at, consumed_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL)
  `).bind(stateHash, challenge, purpose, subject, displayName, recoveryHash, now, expiresAt).run();
  return { stateToken, stateHash, expiresAt };
}

export async function challengeFromRequest(request, db, purpose, now = Math.floor(Date.now() / 1000)) {
  const token = readCookie(request, WEBAUTHN_STATE_COOKIE);
  if (!token || token.length > 200) return null;
  const stateHash = await sha256Hex(token);
  const row = await db.prepare(`
    SELECT state_hash, challenge, purpose, subject, display_name, recovery_hash, expires_at
    FROM webauthn_challenges
    WHERE state_hash = ?1 AND purpose = ?2 AND consumed_at IS NULL AND expires_at > ?3
    LIMIT 1
  `).bind(stateHash, purpose, now).first();
  return row ? { ...row, stateHash } : null;
}

export async function consumeChallenge(db, stateHash, purpose, now = Math.floor(Date.now() / 1000)) {
  const result = await db.prepare(`
    UPDATE webauthn_challenges
    SET consumed_at = ?1
    WHERE state_hash = ?2 AND purpose = ?3 AND consumed_at IS NULL AND expires_at > ?1
    RETURNING subject, display_name, recovery_hash
  `).bind(now, stateHash, purpose).all();
  return result.results?.[0] || null;
}

export async function requireExistingPasskeySession(request, env) {
  const rawCookie = readCookie(request, SESSION_COOKIE);
  if (!rawCookie) return { session: null, response: null };
  const auth = await requireSession(request, env);
  if (auth.response?.status === 401) return { session: null, response: null };
  return auth.response ? { session: null, response: auth.response } : { session: auth.session, response: null };
}

export async function makePasskeyRegistrationOptions({ rpID, subject, displayName, excludeCredentials = [], generate = generateRegistrationOptions }) {
  return generate({
    rpName: 'GennyTracks',
    rpID,
    userName: 'account-' + subject.slice(0, 16),
    userID: new TextEncoder().encode(subject),
    userDisplayName: displayName,
    attestationType: 'none',
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    supportedAlgorithmIDs: PASSKEY_ALGORITHMS,
    excludeCredentials,
  });
}

export async function makePasskeyAuthenticationOptions({ rpID, generate = generateAuthenticationOptions }) {
  return generate({ rpID, userVerification: 'required' });
}

export async function verifyPasskeyRegistration({ credential, challenge, config, verify = verifyRegistrationResponse }) {
  return verify({
    response: credential,
    expectedChallenge: challenge,
    expectedOrigin: config.origin,
    expectedRPID: config.rpID,
    requireUserPresence: true,
    requireUserVerification: true,
    supportedAlgorithmIDs: PASSKEY_ALGORITHMS,
  });
}

export async function verifyPasskeyAuthentication({ credential, record, challenge, config, verify = verifyAuthenticationResponse }) {
  return verify({
    response: credential,
    expectedChallenge: challenge,
    expectedOrigin: config.origin,
    expectedRPID: config.rpID,
    requireUserVerification: true,
    credential: {
      id: record.credential_id,
      publicKey: toUint8Array(record.public_key),
      counter: Number(record.counter) || 0,
      transports: sanitizeTransports(JSON.parse(record.transports_json || '[]')),
    },
  });
}

export function appendStateCookie(response, request, token) {
  response.headers.append('Set-Cookie', cookieHeader(WEBAUTHN_STATE_COOKIE, token, WEBAUTHN_CHALLENGE_SECONDS, request));
  return response;
}

export function clearStateCookie(response, request) {
  response.headers.append('Set-Cookie', clearCookieHeader(WEBAUTHN_STATE_COOKIE, request));
  return response;
}

export function appendSessionCookie(response, request, token) {
  response.headers.append('Set-Cookie', cookieHeader(SESSION_COOKIE, token, SESSION_SECONDS, request));
  return response;
}

export async function createSessionToken() {
  const token = randomToken();
  return { token, tokenHash: await sha256Hex(token) };
}

export async function ownerSetupTokenMatches(submitted, configured) {
  if (typeof submitted !== 'string' || typeof configured !== 'string'
      || submitted.length < 32 || submitted.length > 512
      || configured.length < 32 || configured.length > 512) return false;
  const [left, right] = await Promise.all([sha256Hex(submitted), sha256Hex(configured)]);
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}

export async function recordAuthEvent(db, subject, action, detail = {}, now = Math.floor(Date.now() / 1000)) {
  await db.prepare(`
    INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
    VALUES (?1, ?2, ?3, ?4)
  `).bind(subject, action, JSON.stringify(detail), now).run();
}

export function createRecoveryCode() {
  return 'GT-' + randomToken(32);
}
