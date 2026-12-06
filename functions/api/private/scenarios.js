import {
  isSameOriginWrite, json, randomToken, readJson, requirePilotAccess,
} from '../../_lib/access.js';

const STATE_KEYS = new Set([
  'election', 'mode', 'party', 'region', 'seat', 'view', 'compare', 'q',
  'swingParty', 'swing', 'projection', 'scenario', 'scenarioMethod',
  'scenarioEligibility', 'compareArea', 'compareChanges', 'compareQuery',
  'compareSort', 'compareCompatible', 'lab',
]);
const MAX_STATE_BYTES = 16000;
const MAX_SAVED_PER_ACCOUNT = 50;

function validSavedState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
  if (Object.keys(state).some((key) => !STATE_KEYS.has(key))) return false;
  if (!['scenario', 'lab'].includes(state.view)) return false;
  if (state.election !== undefined && typeof state.election !== 'string') return false;
  if (state.view === 'lab') {
    return Boolean(state.lab && typeof state.lab === 'object'
      && typeof state.lab.releaseId === 'string'
      && typeof state.lab.modelVersion === 'string'
      && typeof state.lab.assumptionSetId === 'string');
  }
  return Boolean(state.scenario && typeof state.scenario === 'object'
    && typeof state.scenario.method === 'string');
}

function releasePin(state) {
  return state.view === 'lab'
    ? state.lab.releaseId + '/' + state.lab.modelVersion + '/' + state.lab.assumptionSetId
    : String(state.scenario.methodVersion || state.scenario.method);
}

export async function onRequestGet({ request, env }) {
  const auth = await requirePilotAccess(request, env);
  if (auth.response) return auth.response;
  try {
    const rows = await env.DB.prepare(`
      SELECT id, name, state_json, release_pin AS releasePin,
        created_at AS createdAt, updated_at AS updatedAt
      FROM private_scenarios
      WHERE subject = ?1
      ORDER BY updated_at DESC
      LIMIT 50
    `).bind(auth.session.subject).all();
    const scenarios = (rows.results || []).map((row) => {
      let state = null;
      try { state = JSON.parse(row.state_json); } catch { /* preserve the row and report invalid state */ }
      return { id: row.id, name: row.name, state, releasePin: row.releasePin, createdAt: row.createdAt, updatedAt: row.updatedAt };
    });
    return json({ scenarios });
  } catch {
    return json({ error: 'private_scenario_service_unavailable' }, 503);
  }
}

export async function onRequestPost({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requirePilotAccess(request, env);
  if (auth.response) return auth.response;
  const parsed = await readJson(request, 20000);
  if (parsed.error) return parsed.error;

  const name = typeof parsed.body.name === 'string' ? parsed.body.name.trim() : '';
  const state = parsed.body.state;
  if (!name || name.length > 80 || !validSavedState(state)) {
    return json({ error: 'invalid_private_scenario' }, 400);
  }

  let stateJson;
  try {
    stateJson = JSON.stringify(state);
    if (new TextEncoder().encode(stateJson).byteLength > MAX_STATE_BYTES) {
      return json({ error: 'private_scenario_too_large' }, 413);
    }
  } catch {
    return json({ error: 'invalid_private_scenario' }, 400);
  }

  try {
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM private_scenarios WHERE subject = ?1')
      .bind(auth.session.subject).first();
    if ((count?.count || 0) >= MAX_SAVED_PER_ACCOUNT) {
      return json({ error: 'private_scenario_limit_reached' }, 409);
    }
    const now = Math.floor(Date.now() / 1000);
    const id = randomToken(18);
    const pin = releasePin(state);
    await env.DB.prepare(`
      INSERT INTO private_scenarios
        (id, subject, name, state_json, release_pin, created_at, updated_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
    `).bind(id, auth.session.subject, name, stateJson, pin, now).run();
    return json({ ok: true, id, name, releasePin: pin, createdAt: now }, 201);
  } catch {
    return json({ error: 'private_scenario_service_unavailable' }, 503);
  }
}
