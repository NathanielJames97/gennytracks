import { isSameOriginWrite, json, requirePilotAccess } from '../../../_lib/access.js';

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
