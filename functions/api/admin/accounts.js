import { json, requireOwner } from '../../_lib/access.js';

export async function onRequestGet({ request, env }) {
  const auth = await requireOwner(request, env);
  if (auth.response) return auth.response;

  const query = new URL(request.url).searchParams.get('q')?.trim().slice(0, 100) || '';
  const now = Math.floor(Date.now() / 1000);
  try {
    const accounts = await env.DB.prepare(`
      SELECT
        a.sub AS subject,
        a.email,
        a.display_name AS name,
        CASE WHEN EXISTS (SELECT 1 FROM account_passwords pw WHERE pw.subject = a.sub) THEN 'password'
          WHEN a.account_kind = 'passkey' THEN 'passkey' ELSE 'legacy' END AS accountKind,
        (SELECT COUNT(*) FROM passkey_credentials p WHERE p.subject = a.sub) AS passkeyCount,
        a.created_at AS createdAt,
        CASE WHEN EXISTS (
          SELECT 1 FROM entitlements e
          WHERE e.subject = a.sub AND e.scope = 'pilot_lab'
            AND e.status = 'active' AND e.expires_at > ?1
        ) THEN 'active' ELSE 'none' END AS accessStatus,
        (
          SELECT e.source FROM entitlements e
          WHERE e.subject = a.sub AND e.scope = 'pilot_lab'
            AND e.status = 'active' AND e.expires_at > ?1
          ORDER BY e.expires_at DESC LIMIT 1
        ) AS accessSource,
        (
          SELECT e.expires_at FROM entitlements e
          WHERE e.subject = a.sub AND e.scope = 'pilot_lab'
            AND e.status = 'active' AND e.expires_at > ?1
          ORDER BY e.expires_at DESC LIMIT 1
        ) AS expiresAt
      FROM accounts a
      WHERE (?2 = '' OR instr(lower(a.email), lower(?2)) > 0
        OR instr(lower(a.display_name), lower(?2)) > 0
        OR instr(lower(a.sub), lower(?2)) > 0)
      ORDER BY a.created_at DESC
      LIMIT 100
    `).bind(now, query).all();

    const audit = await env.DB.prepare(`
      SELECT actor_sub AS actor, action, target_sub AS target, detail_json AS details, created_at AS createdAt
      FROM audit_log ORDER BY id DESC LIMIT 30
    `).all();
    return json({
      accounts: accounts.results || [],
      audit: (audit.results || []).map((row) => {
        let details = {};
        try { details = JSON.parse(row.details || '{}'); } catch { /* malformed legacy audit detail */ }
        return { ...row, details };
      }),
      limit: 100,
    });
  } catch {
    return json({ error: 'admin_service_unavailable' }, 503);
  }
}
