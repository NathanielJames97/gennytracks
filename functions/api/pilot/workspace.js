import { json, requirePilotAccess } from '../../_lib/access.js';

export async function onRequestGet({ request, env }) {
  const auth = await requirePilotAccess(request, env);
  if (auth.response) return auth.response;
  return json({
    access: 'granted',
    workspace: 'pilot_lab',
    privateScenarioLibrary: true,
  });
}
