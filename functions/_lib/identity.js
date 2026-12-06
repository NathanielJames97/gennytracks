import { createRemoteJWKSet, jwtVerify } from 'jose';

const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export async function verifyGoogleIdToken(token, clientId, expectedNonce, jwks = GOOGLE_JWKS) {
  if (!token || !clientId || !expectedNonce) throw new Error('missing_identity_claims');
  const { payload } = await jwtVerify(token, jwks, {
    algorithms: ['RS256'],
    issuer: GOOGLE_ISSUERS,
    audience: clientId,
    clockTolerance: 5,
  });
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (Array.isArray(payload.aud) && audiences.length > 1 && payload.azp !== clientId) {
    throw new Error('authorized_party_mismatch');
  }
  if (payload.azp !== undefined && payload.azp !== clientId) {
    throw new Error('authorized_party_mismatch');
  }
  if (payload.nonce !== expectedNonce) throw new Error('nonce_mismatch');
  if (typeof payload.sub !== 'string' || !payload.sub || payload.email_verified !== true) {
    throw new Error('unverified_google_account');
  }
  if (typeof payload.email !== 'string' || !payload.email || typeof payload.name !== 'string') {
    throw new Error('incomplete_google_profile');
  }
  return {
    sub: payload.sub,
    email: payload.email,
    name: payload.name.slice(0, 200),
    picture: typeof payload.picture === 'string' ? payload.picture.slice(0, 1000) : null,
  };
}
