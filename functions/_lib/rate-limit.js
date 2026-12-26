import { json } from './access.js';

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function clientAddress(request) {
  const cloudflareAddress = request.headers.get('CF-Connecting-IP')?.trim();
  if (cloudflareAddress && cloudflareAddress.length <= 128 && !cloudflareAddress.includes(',')) return cloudflareAddress;
  const hostname = new URL(request.url).hostname;
  if (['localhost', '127.0.0.1', '::1'].includes(hostname)) return 'local-development';
  return '';
}

async function rateBucket(secret, purpose, address, discriminator) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const digest = await crypto.subtle.sign(
    'HMAC', key, new TextEncoder().encode(`gennytracks-auth-rate-v1\0${purpose}\0${address}\0${discriminator}`),
  );
  return hex(digest);
}

export async function enforceAuthRateLimit(request, env, purpose, { limit, windowSeconds, discriminator = '', shared = false }) {
  if (!env?.DB || typeof env.AUTH_RATE_LIMIT_SECRET !== 'string' || env.AUTH_RATE_LIMIT_SECRET.length < 32) {
    return json({ error: 'identity_service_unavailable', message: 'Authentication protection is not configured.' }, 503);
  }
  const address = clientAddress(request);
  if (!address) return json({ error: 'identity_service_unavailable', message: 'Authentication protection is not configured.' }, 503);
  const now = Math.floor(Date.now() / 1000);
  const windowStartedAt = Math.floor(now / windowSeconds) * windowSeconds;
  try {
    const bucketKey = await rateBucket(env.AUTH_RATE_LIMIT_SECRET, purpose, shared?'shared':address, discriminator);
    await env.DB.prepare('DELETE FROM auth_rate_limits WHERE expires_at <= ?1').bind(now).run();
    const bucket = await env.DB.prepare(`
      INSERT INTO auth_rate_limits (bucket_key, window_started_at, attempts, expires_at)
      VALUES (?1, ?2, 1, ?3)
      ON CONFLICT(bucket_key) DO UPDATE SET
        attempts = CASE WHEN auth_rate_limits.window_started_at = excluded.window_started_at
          THEN auth_rate_limits.attempts + 1 ELSE 1 END,
        window_started_at = excluded.window_started_at,
        expires_at = excluded.expires_at
      RETURNING attempts, expires_at
    `).bind(bucketKey, windowStartedAt, windowStartedAt + windowSeconds).first();
    if (!bucket) throw new Error('rate_limit_bucket_missing');
    if (Number(bucket.attempts) > limit) {
      const retryAfter = Math.max(1, Number(bucket.expires_at) - now);
      return json({ error: 'too_many_attempts', message: 'Please wait before trying again.' }, 429, { 'Retry-After': String(retryAfter) });
    }
    return null;
  } catch {
    return json({ error: 'identity_service_unavailable', message: 'Authentication protection is not configured.' }, 503);
  }
}
