import { isSameOriginWrite, json, readJson, requirePilotAccess } from '../../../_lib/access.js';
import { releasePin, validSavedState } from '../../../_lib/private-scenario-state.js';

export async function onRequestPut({ request, env, params }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requirePilotAccess(request, env);
  if (auth.response) return auth.response;

  const id = typeof params?.id === 'string' ? params.id.slice(0, 80) : '';
  if (!id) return json({ error: 'invalid_private_scenario_id' }, 400);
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
    if (new TextEncoder().encode(stateJson).byteLength > 16000) {
      return json({ error: 'private_scenario_too_large' }, 413);
    }
  } catch {
    return json({ error: 'invalid_private_scenario' }, 400);
  }
  try {
    const now = Math.floor(Date.now() / 1000);
    const result = await env.DB.prepare(`
      UPDATE private_scenarios
      SET name = ?1, state_json = ?2, release_pin = ?3, updated_at = ?4
      WHERE id = ?5 AND subject = ?6
    `).bind(name, stateJson, releasePin(state), now, id, auth.session.subject).run();
    if (!result.meta?.changes) return json({ error: 'private_scenario_not_found' }, 404);
    return json({ ok: true, id, name, releasePin: releasePin(state), updatedAt: now });
  } catch {
    return json({ error: 'private_scenario_service_unavailable' }, 503);
  }
}

export async function onRequestDelete({ request, env, params }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requirePilotAccess(request, env);
  if (auth.response) return auth.response;

  const id = typeof params?.id === 'string' ? params.id.slice(0, 80) : '';
  if (!id) return json({ error: 'invalid_private_scenario_id' }, 400);
  try {
    const result = await env.DB.prepare('DELETE FROM private_scenarios WHERE id = ?1 AND subject = ?2')
      .bind(id, auth.session.subject).run();
    if (!result.meta?.changes) return json({ error: 'private_scenario_not_found' }, 404);
    return json({ ok: true, deleted: true });
  } catch {
    return json({ error: 'private_scenario_service_unavailable' }, 503);
  }
}
