import { json, requireOwner } from '../../_lib/access.js';
import { billingEnabled } from '../../_lib/billing-access.js';
import { PLAN_ORDER } from '../../../src/lib/billing-plans.mjs';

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
    let rows = accounts.results || [];
    if (billingEnabled(request, env) && rows.length) {
      const placeholders = rows.map((_, i) => '?' + (i + 1)).join(',');
      const billing = await env.DB.prepare(`
        SELECT c.subject, s.tier, s.status, s.paid_until, s.observed_at,
          EXISTS(SELECT 1 FROM billing_risk_holds h WHERE h.subject=c.subject) AS held
        FROM billing_customers c LEFT JOIN billing_subscriptions s ON s.subject=c.subject
        WHERE c.subject IN (${placeholders}) ORDER BY s.observed_at DESC
      `).bind(...rows.map(row => row.subject)).all();
      rows = rows.map(row => {
        const matched = (billing.results || []).filter(item => item.subject === row.subject);
        const held = matched.some(item => item.held);
        const active = matched.filter(item => item.status === 'active' && item.paid_until > now)
          .sort((a,b) => PLAN_ORDER.indexOf(b.tier) - PLAN_ORDER.indexOf(a.tier))[0];
        return { ...row, billing: { tier: !held && active ? active.tier : 'free',
          status: held ? 'review_required' : active ? 'active' : matched[0]?.status || 'none',
          paidUntil: !held && active ? active.paid_until : null } };
      });
    }
    return json({
      accounts: rows,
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
