import {
  OAUTH_STATE_COOKIE, cookieHeader, json, randomToken, requireDatabase,
  safeAccessReturnTo, sha256Base64Url, sha256Hex,
} from '../../_lib/access.js';

export async function onRequestGet({ request, env }) {
  const unavailable = requireDatabase(env);
  if (unavailable) return unavailable;
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return json({ error: 'identity_provider_not_configured', message: 'Google sign-in is not configured for this deployment.' }, 503);
  }

  try {
    const state = randomToken();
    const nonce = randomToken();
    const codeVerifier = randomToken(48);
    const codeChallenge = await sha256Base64Url(codeVerifier);
    const returnTo = safeAccessReturnTo(new URL(request.url).searchParams.get('returnTo'), request);
    const now = Math.floor(Date.now() / 1000);
    const expiresAt = now + 600;
    const stateHash = await sha256Hex(state);

    await env.DB.prepare('DELETE FROM oauth_attempts WHERE expires_at <= ?1').bind(now).run();
    await env.DB.prepare(`
      INSERT INTO oauth_attempts (state_hash, nonce, code_verifier, return_to, expires_at, created_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    `).bind(stateHash, nonce, codeVerifier, returnTo, expiresAt, now).run();

    const callbackUrl = new URL('/api/auth/callback', request.url);
    const authorizationUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authorizationUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
    authorizationUrl.searchParams.set('redirect_uri', callbackUrl.href);
    authorizationUrl.searchParams.set('response_type', 'code');
    authorizationUrl.searchParams.set('scope', 'openid email profile');
    authorizationUrl.searchParams.set('state', state);
    authorizationUrl.searchParams.set('nonce', nonce);
    authorizationUrl.searchParams.set('code_challenge', codeChallenge);
    authorizationUrl.searchParams.set('code_challenge_method', 'S256');
    authorizationUrl.searchParams.set('prompt', 'select_account');

    return new Response(null, {
      status: 302,
      headers: {
        Location: authorizationUrl.href,
        'Cache-Control': 'no-store',
        'Set-Cookie': cookieHeader(OAUTH_STATE_COOKIE, state, 600, request),
      },
    });
  } catch {
    return json({ error: 'identity_service_unavailable' }, 503);
  }
}
