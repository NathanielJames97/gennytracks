// Keep feature flags and database reads separate from Stripe's payment adapter.
export function organisationsEnabled(env){return env?.ORGANISATIONS_ENABLED==='true';}
export const ACTIVE_ORG_SQL=`o.status='active' AND (
  o.pilot_expires_at > ?1 OR (
    EXISTS(SELECT 1 FROM billing_subscriptions bs WHERE bs.subject=o.billing_subject AND bs.tier='institutional' AND bs.status='active' AND bs.paid_until>?1)
    AND NOT EXISTS(SELECT 1 FROM billing_risk_holds h WHERE h.subject=o.billing_subject)
  )
)`;
export async function organisationEntitled(db,subject,now=Math.floor(Date.now()/1000)){
  const row=await db.prepare(`SELECT o.id FROM organisations o JOIN organisation_members m ON m.org_id=o.id
    WHERE m.subject=?2 AND ${ACTIVE_ORG_SQL} LIMIT 1`).bind(now,subject).first();
  return Boolean(row);
}
export async function memberships(db,subject,now=Math.floor(Date.now()/1000)) {
  const r=await db.prepare(`SELECT o.id,o.name,o.licence_kind AS licenceKind,o.seat_limit AS seatLimit,
    CASE WHEN ${ACTIVE_ORG_SQL} THEN 1 ELSE 0 END AS active,m.role,
    (SELECT COUNT(*) FROM organisation_members x WHERE x.org_id=o.id) AS members,
    CASE WHEN o.pilot_expires_at>?1 THEN 'pilot' ELSE 'stripe' END AS licenceSource,
    CASE WHEN o.pilot_expires_at>?1 THEN o.pilot_expires_at ELSE
      (SELECT MAX(bs.paid_until) FROM billing_subscriptions bs WHERE bs.subject=o.billing_subject AND bs.tier='institutional' AND bs.status='active') END AS expiresAt
    FROM organisations o JOIN organisation_members m ON m.org_id=o.id WHERE m.subject=?2 ORDER BY lower(o.name)`).bind(now,subject).all();
  return (r.results||[]).map(x=>({...x,active:!!x.active}));
}
