import { makePasskeyAuthenticationOptions, appendStateCookie, saveChallenge, sameOriginFailure, webAuthnConfig, webAuthnUnavailable } from '../../../_lib/passkeys.js';
import { json } from '../../../_lib/access.js';
import { enforceAuthRateLimit } from '../../../_lib/rate-limit.js';

export async function onRequestPost({ request, env }, dependencies = {}) {
  const sameOrigin = sameOriginFailure(request);
  if (sameOrigin) return sameOrigin;
  const unavailable = webAuthnUnavailable(request, env);
  if (unavailable) return unavailable;
  const limited = await enforceAuthRateLimit(request, env, 'passkey-login-options', { limit: 20, windowSeconds: 900 });
  if (limited) return limited;
  const config = webAuthnConfig(request, env);
  try {
    const options = await makePasskeyAuthenticationOptions({
      rpID: config.rpID,
      ...(dependencies.generateAuthenticationOptions ? { generate: dependencies.generateAuthenticationOptions } : {}),
    });
    const state = await saveChallenge(env.DB, { challenge: options.challenge, purpose: 'login' });
    return appendStateCookie(json(options), request, state.stateToken);
  } catch {
    return json({ error: 'passkey_service_unavailable' }, 503);
  }
}
