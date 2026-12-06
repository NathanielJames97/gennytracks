import { json, requireOwner, isSameOriginWrite, sha256Hex } from '../../_lib/access.js';
import { createRecoveryCode } from '../../_lib/passkeys.js';

export async function onRequestPost({ request, env }) {
  if (!isSameOriginWrite(request)) return json({ error: 'same_origin_required' }, 403);
  const auth = await requireOwner(request, env);
  if (auth.response) return auth.response;
  try {
    const recoveryCode = createRecoveryCode();
    const codeHash = await sha256Hex(recoveryCode);
    const now = Math.floor(Date.now() / 1000);
    const results = await env.DB.batch([
      env.DB.prepare(`UPDATE owner_recovery_codes SET code_hash = ?1, created_at = ?2 WHERE singleton_id = 1 AND subject = ?3`)
        .bind(codeHash, now, auth.session.subject),
      env.DB.prepare(`
        INSERT INTO auth_audit_log (actor_sub, action, detail_json, created_at)
        SELECT ?1, 'recovery_code_rotated', '{}', ?2 WHERE changes() = 1
      `).bind(auth.session.subject, now),
    ]);
    if (!results?.[0]?.meta?.changes) return json({ error: 'owner_recovery_unavailable' }, 409);
    return json({ recoveryCode });
  } catch {
    return json({ error: 'owner_recovery_unavailable' }, 503);
  }
}
