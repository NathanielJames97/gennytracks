import {
  appendStateCookie, makePasskeyRegistrationOptions,
  requireExistingPasskeySession, sameOriginFailure, saveChallenge,
  sanitizeTransports, webAuthnConfig, webAuthnUnavailable,
} from '../../../_lib/passkeys.js';
import { json, readJson } from '../../../_lib/access.js';
import { enforceAuthRateLimit } from '../../../_lib/rate-limit.js';

export async function onRequestPost({ request, env }, dependencies = {}) {
  const sameOrigin = sameOriginFailure(request);
  if (sameOrigin) return sameOrigin;
  const unavailable = webAuthnUnavailable(request, env);
  if (unavailable) return unavailable;
  const parsed = await readJson(request, 4096);
  if (parsed.error) return parsed.error;
  const config = webAuthnConfig(request, env);

  try {
    const auth = await requireExistingPasskeySession(request, env);
    if (auth.response) return auth.response;
    if (!auth.session) return json({ error: 'invitation_required', message: 'Accounts are available by invitation only.' }, 403);
    const limited = await enforceAuthRateLimit(request, env, 'passkey-add', {
      limit: 6, windowSeconds: 3600, discriminator: auth.session.subject,
    });
    if (limited) return limited;
    let subject = auth.session.subject;
    let displayName = auth.session.display_name || 'GennyTracks account';
    const purpose = 'add_passkey';
    let excludeCredentials = [];
    const rows = await env.DB.prepare(`
      SELECT credential_id, transports_json FROM passkey_credentials WHERE subject = ?1
    `).bind(subject).all();
    excludeCredentials = (rows.results || []).map((row) => {
      let transports = [];
      try { transports = sanitizeTransports(JSON.parse(row.transports_json || '[]')); } catch { /* ignore old malformed metadata */ }
      return { id: row.credential_id, transports };
    });

    const generate = dependencies.generateRegistrationOptions;
    const options = await makePasskeyRegistrationOptions({
      rpID: config.rpID, subject, displayName, excludeCredentials,
      ...(generate ? { generate } : {}),
    });
    const state = await saveChallenge(env.DB, {
      challenge: options.challenge, purpose, subject, displayName,
    });
    return appendStateCookie(json(options, 200), request, state.stateToken);
  } catch {
    return json({ error: 'passkey_service_unavailable' }, 503);
  }
}
