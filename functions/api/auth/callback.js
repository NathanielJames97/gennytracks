import { verifyGoogleIdToken } from '../../_lib/identity.js';
import {
  OAUTH_STATE_COOKIE, SESSION_COOKIE, SESSION_SECONDS, clearCookieHeader,
  cookieHeader, json, randomToken, readCookie, safeAccessReturnTo, sha256Hex,
} from '../../_lib/access.js';

function redirectTo(path, request, setCookies = []) {
  const response = new Response(null, {
    status: 302,
    headers: { Location: new URL(path, request.url).href, 'Cache-Control': 'no-store' },
  });
  for (const cookie of setCookies) response.headers.append('Set-Cookie', cookie);
  return response;
}

function accessReturnWithStatus(path, status) {
  const parsed = new URL(path, 'https://local.invalid');
  parsed.searchParams.set('signin', status);
  return parsed.pathname + parsed.search + parsed.hash;
}

export async function onRequestGet({ request, env }, dependencies = {}) {
  if (!env.DB || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return json({ error: 'identity_provider_not_configured' }, 503);
  }

  const url = new URL(request.url);
  const state = url.searchParams.get('state');
  const stateCookie = readCookie(request, OAUTH_STATE_COOKIE);
  const clearState = clearCookieHeader(OAUTH_STATE_COOKIE, request);
  if (!state || !stateCookie || state !== stateCookie || state.length > 200) {
    return redirectTo('/?view=access&signin=failed', request, [clearState]);
  }

  try {
    const stateHash = await sha256Hex(state);
    const now = Math.floor(Date.now() / 1000);
    const result = await env.DB.prepare(`
      DELETE FROM oauth_attempts
      WHERE state_hash = ?1 AND expires_at > ?2
      RETURNING nonce, code_verifier, return_to
    `).bind(stateHash, now).all();
    const attempt = result.results?.[0];
    if (!attempt) return redirectTo('/?view=access&signin=failed', request, [clearState]);

    const returnTo = safeAccessReturnTo(attempt.return_to, request);
    if (url.searchParams.has('error') || !url.searchParams.get('code')) {
      return redirectTo(accessReturnWithStatus(returnTo, 'cancelled'), request, [clearState]);
    }

    const callbackUrl = new URL('/api/auth/callback', request.url);
    const form = new URLSearchParams({
      code: url.searchParams.get('code'),
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: callbackUrl.href,
      grant_type: 'authorization_code',
      code_verifier: attempt.code_verifier,
    });
    const providerFetch = dependencies.fetch || globalThis.fetch;
    const verifyToken = dependencies.verifyGoogleIdToken || verifyGoogleIdToken;
    const tokenResponse = await providerFetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });
    if (!tokenResponse.ok) return redirectTo(accessReturnWithStatus(returnTo, 'failed'), request, [clearState]);
    const tokenBody = await tokenResponse.json();
    const profile = await verifyToken(tokenBody.id_token, env.GOOGLE_CLIENT_ID, attempt.nonce);

    const createdAt = Math.floor(Date.now() / 1000);
    const expiresAt = createdAt + SESSION_SECONDS;
    const sessionToken = randomToken();
    const sessionHash = await sha256Hex(sessionToken);
    await env.DB.batch([
      env.DB.prepare(`
        INSERT INTO accounts (sub, email, display_name, picture_url, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?5)
        ON CONFLICT(sub) DO UPDATE SET
          email = excluded.email,
          display_name = excluded.display_name,
          picture_url = excluded.picture_url,
          updated_at = excluded.updated_at
      `).bind(profile.sub, profile.email, profile.name, profile.picture, createdAt),
      env.DB.prepare(`
        INSERT INTO sessions (token_hash, subject, created_at, expires_at, revoked_at)
        VALUES (?1, ?2, ?3, ?4, NULL)
      `).bind(sessionHash, profile.sub, createdAt, expiresAt),
    ]);

    return redirectTo(returnTo, request, [
      clearState,
      cookieHeader(SESSION_COOKIE, sessionToken, SESSION_SECONDS, request),
    ]);
  } catch {
    return redirectTo('/?view=access&signin=failed', request, [clearState]);
  }
}
