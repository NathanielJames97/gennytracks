import { featureAccess,billingEnabled } from './billing-access.js';
export const SESSION_COOKIE = 'gt_session';
export const OAUTH_STATE_COOKIE = 'gt_oauth_state';
export const SESSION_SECONDS = 8 * 60 * 60;

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      ...extraHeaders,
    },
  });
}

export function randomToken(byteCount = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function sha256Base64Url(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  let binary = '';
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function cookieHeader(name, value, maxAge, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return name + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + secure;
}

export function readCookie(request, name) {
  const prefix = name + '=';
  const cookie = (request.headers.get('Cookie') || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  return cookie ? cookie.slice(prefix.length) : null;
}

export function clearCookieHeader(name, request) {
  return cookieHeader(name, '', 0, request);
}

export function requireDatabase(env) {
  if (!env?.DB || typeof env.DB.prepare !== 'function') {
    return json({ error: 'identity_service_unavailable', message: 'The account service is not configured.' }, 503);
  }
  return null;
}

export async function getSession(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const now = Math.floor(Date.now() / 1000);
  return env.DB.prepare(`
    SELECT s.subject, s.expires_at, s.auth_method, a.email, a.display_name
    FROM sessions s JOIN accounts a ON a.sub = s.subject
    WHERE s.token_hash = ?1 AND s.revoked_at IS NULL AND s.expires_at > ?2
    LIMIT 1
  `).bind(tokenHash, now).first();
}

export async function requireSession(request, env) {
  const unavailable = requireDatabase(env);
  if (unavailable) return { response: unavailable };
  const session = await getSession(request, env);
  if (!session) return { response: json({ error: 'authentication_required' }, 401) };
  return { session };
}

export async function requirePilotAccess(request, env) {
  const auth = await requireSession(request, env);
  if (auth.response) return auth;
  const now = Math.floor(Date.now() / 1000);
  const grant = await env.DB.prepare(`
    SELECT id, source, expires_at
    FROM entitlements
    WHERE subject = ?1 AND scope = 'pilot_lab' AND status = 'active' AND expires_at > ?2
    ORDER BY expires_at DESC LIMIT 1
  `).bind(auth.session.subject, now).first();
  if (!grant) {
    try {
      if (billingEnabled(request,env)&&['password','passkey'].includes(auth.session.auth_method)&&await isOwnerSubject(env.DB,auth.session.subject))return {...auth,grant:{source:'owner'}};
      if (await featureAccess(request, env, auth.session.subject, 'privateResearch')) return { ...auth, grant: { source: 'stripe' } };
    } catch { return { response: json({ error: 'billing_unavailable' }, 503) }; }
    return { response: json({ error: 'pilot_access_required' }, 403) };
  }
  return { ...auth, grant };
}

export async function requireOwner(request, env) {
  const unavailable = requireDatabase(env);
  if (unavailable) return { response: unavailable };
  const auth = await requireSession(request, env);
  if (auth.response) return auth;
  if (!['passkey', 'password'].includes(auth.session.auth_method)) {
    return { response: json({ error: 'owner_authentication_required' }, 403) };
  }
  const owner = await env.DB.prepare('SELECT subject FROM site_owner WHERE singleton_id = 1 LIMIT 1').first();
  if (!owner) {
    return { response: json({ error: 'owner_not_configured', message: 'Owner access has not been bootstrapped.' }, 503) };
  }
  if (auth.session.subject !== owner.subject) {
    return { response: json({ error: 'forbidden' }, 403) };
  }
  return auth;
}

export async function isOwnerSubject(db, subject) {
  if (!db || typeof subject !== 'string' || !subject) return false;
  const owner = await db.prepare('SELECT subject FROM site_owner WHERE singleton_id = 1 LIMIT 1').first();
  return owner?.subject === subject;
}

export function isSameOriginWrite(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function readJson(request, maxBytes = 4096) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return { error: json({ error: 'json_required' }, 415) };
  }
  const length = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(length) && length > maxBytes) {
    return { error: json({ error: 'request_too_large' }, 413) };
  }
  try {
    const reader = request.body?.getReader();
    if (!reader) return { error: json({ error: 'invalid_json' }, 400) };
    const decoder = new TextDecoder();
    let raw = '';
    let bytesRead = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytesRead += chunk.value.byteLength;
      if (bytesRead > maxBytes) {
        try { await reader.cancel(); } catch { /* the bounded request is already rejected */ }
        return { error: json({ error: 'request_too_large' }, 413) };
      }
      raw += decoder.decode(chunk.value, { stream: true });
    }
    raw += decoder.decode();
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid_body');
    return { body };
  } catch {
    return { error: json({ error: 'invalid_json' }, 400) };
  }
}
export function safeAccessReturnTo(value, request) {
  const fallback = '/?view=access';
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  try {
    const parsed = new URL(value, request.url);
    if (parsed.origin !== new URL(request.url).origin || parsed.pathname !== '/') return fallback;
    const view = parsed.searchParams.get('view');
    if (!['access', 'admin'].includes(view)) return fallback;
    return '/' + parsed.search + parsed.hash;
  } catch {
    return fallback;
  }
}
